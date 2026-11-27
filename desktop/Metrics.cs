using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

/// <summary>
/// 进程级物理内存精确采样。
/// 关键点：WS（Working Set）会重复计算进程间共享页，不能直接相加当作“实际占用”；
/// 因此额外提供 Private Working Set（仅私有驻留页）与 Private Bytes（私有提交）。
/// </summary>
static class MemProbe
{
    [StructLayout(LayoutKind.Sequential)]
    struct PMC_EX
    {
        public uint cb;
        public uint PageFaultCount;
        public UIntPtr PeakWorkingSetSize;
        public UIntPtr WorkingSetSize;
        public UIntPtr QuotaPeakPagedPoolUsage;
        public UIntPtr QuotaPagedPoolUsage;
        public UIntPtr QuotaPeakNonPagedPoolUsage;
        public UIntPtr QuotaNonPagedPoolUsage;
        public UIntPtr PagefileUsage;
        public UIntPtr PeakPagefileUsage;
        public UIntPtr PrivateUsage;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MBI
    {
        public IntPtr BaseAddress;
        public IntPtr AllocationBase;
        public uint AllocationProtect;
        public IntPtr RegionSize;
        public uint State;
        public uint Protect;
        public uint Type;
    }

    [DllImport("psapi.dll", SetLastError = true)]
    static extern bool GetProcessMemoryInfo(IntPtr h, out PMC_EX c, uint cb);

    [DllImport("psapi.dll", SetLastError = true)]
    static extern bool QueryWorkingSet(IntPtr h, [Out] byte[] buf, uint cb);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr h);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern UIntPtr VirtualQueryEx(IntPtr h, IntPtr addr, out MBI mbi, UIntPtr len);

    const uint ProcessQueryInformation = 0x0400;
    const uint ProcessVmRead = 0x0010;
    const uint MemPrivate = 0x20000;
    const int PageSize = 4096;

    internal sealed class ProcMem
    {
        public int Pid;
        public string Kind = "Unknown";
        public long WorkingSet;          // 总工作集（含共享页）
        public long PrivateWorkingSet = -1; // 私有驻留页；-1 表示采集失败
        public long PrivateBytes;        // 私有提交
        public long CpuMs;
    }

    static UIntPtr Query(IntPtr h)
    {
        if (h == IntPtr.Zero) return UIntPtr.Zero;
        var mbi = new MBI();
        return VirtualQueryEx(h, IntPtr.Zero, out mbi, (UIntPtr)Marshal.SizeOf(typeof(MBI)));
    }

    /// <summary>通过 QueryWorkingSet 取驻留页地址，再用 VirtualQueryEx 按 MEM_PRIVATE 分类求和。
    /// 带硬性时间预算（默认 400ms/进程）与区域数上限，超限返回 -1，绝不长时间占用调用线程。</summary>
    static long ReadPrivateWorkingSet(IntPtr h)
    {
        var budget = Stopwatch.StartNew();
        try
        {
            byte[] buf = null;
            // 从 2MB 起（约覆盖 256MB 工作集），最多 16MB；避免小缓冲反复失败
            for (int attempt = 0; attempt < 4; attempt++)
            {
                uint size = (uint)(2 * 1024 * 1024 << attempt); // 2MB,4MB,8MB,16MB
                var candidate = new byte[size];
                if (QueryWorkingSet(h, candidate, size)) { buf = candidate; break; }
                int err = Marshal.GetLastWin32Error();
                if (err != 24 && err != 122) return -1;
                if (budget.ElapsedMilliseconds > 600) return -1;
            }
            if (buf == null) return -1;

            bool x64 = IntPtr.Size == 8;
            long count = x64 ? Marshal.ReadInt64(buf, 0) : Marshal.ReadInt32(buf, 0);
            long maxEntries = (buf.Length - 8) / (x64 ? 8 : 4);
            if (count <= 0 || count > maxEntries) return -1;

            var pages = new long[count];
            int off = 8;
            for (long i = 0; i < count; i++)
            {
                long raw = x64 ? Marshal.ReadInt64(buf, off) : Marshal.ReadInt32(buf, off);
                off += x64 ? 8 : 4;
                pages[i] = raw & ~0xFFFL;
            }
            Array.Sort(pages);

            long privatePages = 0;
            long idx = 0;
            long addr = 0;
            long regions = 0;
            const long MaxRegions = 60000;
            while (addr < long.MaxValue)
            {
                if (++regions > MaxRegions || budget.ElapsedMilliseconds > 400) return -1;
                MBI mbi;
                if (VirtualQueryEx(h, new IntPtr(addr), out mbi, (UIntPtr)Marshal.SizeOf(typeof(MBI))) == UIntPtr.Zero) break;
                long baseAddr = mbi.BaseAddress.ToInt64();
                long regionSize = mbi.RegionSize.ToInt64();
                if (regionSize <= 0) break;
                long end = baseAddr + regionSize;
                while (idx < pages.Length && pages[idx] < baseAddr) idx++;
                long start = idx;
                while (idx < pages.Length && pages[idx] < end) idx++;
                if (mbi.Type == MemPrivate) privatePages += idx - start;
                addr = end;
                if (end <= baseAddr) break;
            }
            return privatePages * PageSize;
        }
        catch { return -1; }
    }

    internal static ProcMem Sample(int pid, string kind)
    {
        var result = new ProcMem { Pid = pid, Kind = kind };
        IntPtr h = IntPtr.Zero;
        try
        {
            h = OpenProcess(ProcessQueryInformation | ProcessVmRead, false, pid);
            if (h != IntPtr.Zero)
            {
                PMC_EX counters;
                uint sz = (uint)Marshal.SizeOf(typeof(PMC_EX));
                if (GetProcessMemoryInfo(h, out counters, sz))
                {
                    result.WorkingSet = (long)counters.WorkingSetSize.ToUInt64();
                    result.PrivateBytes = (long)counters.PrivateUsage.ToUInt64();
                }
                result.PrivateWorkingSet = ReadPrivateWorkingSet(h);
            }
        }
        catch { }
        finally { if (h != IntPtr.Zero) CloseHandle(h); }

        if (result.WorkingSet == 0)
        {
            try { using (var p = Process.GetProcessById(pid)) { result.WorkingSet = p.WorkingSet64; } }
            catch { }
        }
        try
        {
            using (var p = Process.GetProcessById(pid))
                result.CpuMs = (long)p.TotalProcessorTime.TotalMilliseconds;
        }
        catch { }
        return result;
    }

    static string KindOf(CoreWebView2ProcessInfo info)
    {
        try
        {
            var prop = info.GetType().GetProperty("Kind");
            if (prop != null)
            {
                object v = prop.GetValue(info, null);
                if (v != null) return v.ToString();
            }
        }
        catch { }
        return "WebView2";
    }

    /// <summary>轻量采样：仅 WorkingSet + PrivateBytes（单次 GetProcessMemoryInfo，微秒级）。
    /// 绝不在这里做 QueryWorkingSet 全量页扫描，避免阻塞调用线程。</summary>
    internal static ProcMem SampleLight(int pid, string kind)
    {
        var result = new ProcMem { Pid = pid, Kind = kind, PrivateWorkingSet = -1 };
        IntPtr h = IntPtr.Zero;
        try
        {
            h = OpenProcess(ProcessQueryInformation, false, pid);
            if (h != IntPtr.Zero)
            {
                PMC_EX c;
                if (GetProcessMemoryInfo(h, out c, (uint)Marshal.SizeOf(typeof(PMC_EX))))
                {
                    result.WorkingSet = (long)c.WorkingSetSize.ToUInt64();
                    result.PrivateBytes = (long)c.PrivateUsage.ToUInt64();
                }
            }
        }
        catch { }
        finally { if (h != IntPtr.Zero) CloseHandle(h); }

        if (result.WorkingSet == 0)
        {
            try { using (var p = Process.GetProcessById(pid)) { result.WorkingSet = p.WorkingSet64; } }
            catch { }
        }
        try
        {
            using (var p = Process.GetProcessById(pid))
                result.CpuMs = (long)p.TotalProcessorTime.TotalMilliseconds;
        }
        catch { }
        return result;
    }

    /// <summary>精细 Private Working Set（逐页扫描，成本高），仅供 --mem-profile 使用。</summary>
    internal static void FillPrivateWorkingSet(ProcMem target)
    {
        IntPtr h = IntPtr.Zero;
        try
        {
            h = OpenProcess(ProcessQueryInformation | ProcessVmRead, false, target.Pid);
            if (h != IntPtr.Zero) target.PrivateWorkingSet = ReadPrivateWorkingSet(h);
        }
        catch { }
        finally { if (h != IntPtr.Zero) CloseHandle(h); }
    }

    /// <summary>采集宿主 + 全部 WebView2 子进程，按进程类型归类。</summary>
    internal static List<ProcMem> CaptureAll(CoreWebView2Environment env, int hostPid)
    {
        var list = new List<ProcMem>();
        list.Add(Sample(hostPid, "Host"));
        if (env == null) return list;
        try
        {
            foreach (var info in env.GetProcessInfos())
            {
                if (info.ProcessId == hostPid) continue;
                list.Add(Sample(info.ProcessId, KindOf(info)));
            }
        }
        catch { }
        return list;
    }

    internal static Dictionary<string, long> Totals(List<ProcMem> procs)
    {
        long ws = 0, pws = 0, pb = 0, cpu = 0;
        bool pwsOk = true;
        foreach (var p in procs)
        {
            ws += p.WorkingSet;
            pb += p.PrivateBytes;
            cpu += p.CpuMs;
            if (p.PrivateWorkingSet < 0) pwsOk = false; else pws += p.PrivateWorkingSet;
        }
        return new Dictionary<string, long>
        {
            { "ws", ws }, { "privateWs", pwsOk ? pws : -1 }, { "privateBytes", pb }, { "cpuMs", cpu }
        };
    }

    /// <summary>按进程类型汇总，用于定位真正的内存消耗来源。</summary>
    internal static Dictionary<string, Dictionary<string, long>> ByKind(List<ProcMem> procs)
    {
        var map = new Dictionary<string, Dictionary<string, long>>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in procs)
        {
            string kind = string.IsNullOrEmpty(p.Kind) ? "Unknown" : p.Kind;
            Dictionary<string, long> agg;
            if (!map.TryGetValue(kind, out agg))
            {
                agg = new Dictionary<string, long> { { "count", 0 }, { "ws", 0 }, { "privateWs", 0 }, { "privateBytes", 0 } };
                map[kind] = agg;
            }
            agg["count"] = agg["count"] + 1;
            agg["ws"] = agg["ws"] + p.WorkingSet;
            agg["privateBytes"] = agg["privateBytes"] + p.PrivateBytes;
            if (p.PrivateWorkingSet > 0) agg["privateWs"] = agg["privateWs"] + p.PrivateWorkingSet;
        }
        return map;
    }
}
