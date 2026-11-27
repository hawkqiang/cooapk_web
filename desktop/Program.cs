using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    internal const string CoolapkUA =
        "Dalvik/2.1.0 (Linux; U; Android 16; 23113RKC6C Build/AQ3A.250226.002) (#Build; Redmi; 23113RKC6C; AQ3A.250226.002; 16) +CoolMarket/16.2.0-2604201-universal";

    [STAThread]
    static void Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;
        // 图片拦截器为每张图代取，.NET Framework 默认连接上限仅 2，会导致大量并发图片排队 → 页面白屏挂起。
        ServicePointManager.DefaultConnectionLimit = 64;
        ServicePointManager.Expect100Continue = false;
        var clock = Stopwatch.StartNew();
        bool measure = false;
        bool dev = false;
        bool testLogin = false;
        bool uiTest = false;
        int soak = 0;
        bool memProfile = false;
        bool snapshot = false;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--measure") measure = true;
            else if (args[i] == "--dev") dev = true;
            else if (args[i] == "--test-login") testLogin = true;
            else if (args[i] == "--ui-test") uiTest = true;
            else if (args[i] == "--mem-profile") memProfile = true;
            else if (args[i] == "--snapshot") snapshot = true;
            else if (args[i].StartsWith("--soak=", StringComparison.OrdinalIgnoreCase))
            {
                int m;
                if (int.TryParse(args[i].Substring(7), out m) && m > 0 && m <= 180) soak = m;
            }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainWindow(clock, measure, dev, testLogin, uiTest, soak, memProfile, snapshot));
    }
}

sealed class AccountEntry
{
    public string uid;
    public string username;
    public string avatar;
    public string cookie;
    public long updatedAt;
}

sealed class AccountStore
{
    readonly string filePath;
    readonly object sync = new object();
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
    string activeUid;
    readonly List<AccountEntry> items = new List<AccountEntry>();

    internal AccountStore(string dataDir)
    {
        filePath = Path.Combine(dataDir, "accounts.json");
        Load();
    }

    void Load()
    {
        lock (sync)
        {
            items.Clear();
            activeUid = null;
            if (!File.Exists(filePath)) return;
            try
            {
                var root = json.DeserializeObject(File.ReadAllText(filePath, Encoding.UTF8)) as Dictionary<string, object>;
                if (root == null) return;
                activeUid = Str(root, "activeUid");
                var arr = root.ContainsKey("accounts") ? root["accounts"] as object[] : null;
                if (arr != null)
                {
                    for (int i = 0; i < arr.Length; i++)
                    {
                        var o = arr[i] as Dictionary<string, object>;
                        if (o == null) continue;
                        var cookie = Str(o, "cookie");
                        var uid = Str(o, "uid");
                        if (string.IsNullOrEmpty(cookie) || string.IsNullOrEmpty(uid)) continue;
                        items.Add(new AccountEntry
                        {
                            uid = uid,
                            username = Str(o, "username"),
                            avatar = Str(o, "avatar"),
                            cookie = cookie,
                            updatedAt = Num(o, "updatedAt")
                        });
                    }
                }
            }
            catch { }
        }
    }

    void SaveLocked()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(filePath));
            var list = new List<Dictionary<string, object>>();
            for (int i = 0; i < items.Count; i++)
            {
                var a = items[i];
                list.Add(new Dictionary<string, object>
                {
                    { "uid", a.uid },
                    { "username", a.username ?? "" },
                    { "avatar", a.avatar ?? "" },
                    { "cookie", a.cookie },
                    { "updatedAt", a.updatedAt }
                });
            }
            var root = new Dictionary<string, object>
            {
                { "activeUid", activeUid ?? "" },
                { "accounts", list }
            };
            File.WriteAllText(filePath, json.Serialize(root), Encoding.UTF8);
        }
        catch { }
    }

    internal string ActiveCookie()
    {
        lock (sync)
        {
            if (string.IsNullOrEmpty(activeUid)) return null;
            for (int i = 0; i < items.Count; i++)
                if (items[i].uid == activeUid) return items[i].cookie;
            return null;
        }
    }

    internal Dictionary<string, object> PublicState()
    {
        lock (sync)
        {
            var list = new List<Dictionary<string, object>>();
            for (int i = 0; i < items.Count; i++)
            {
                var a = items[i];
                list.Add(new Dictionary<string, object>
                {
                    { "uid", a.uid },
                    { "username", a.username ?? ("用户 " + a.uid) },
                    { "avatar", a.avatar ?? "" },
                    { "updatedAt", a.updatedAt }
                });
            }
            return new Dictionary<string, object>
            {
                { "activeUid", activeUid ?? "" },
                { "accounts", list }
            };
        }
    }

    internal Dictionary<string, object> Upsert(string cookie, string uid, string username, string avatar)
    {
        lock (sync)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            AccountEntry found = null;
            for (int i = 0; i < items.Count; i++)
                if (items[i].uid == uid) { found = items[i]; break; }
            if (found == null)
            {
                found = new AccountEntry { uid = uid };
                items.Insert(0, found);
            }
            found.cookie = cookie;
            if (!string.IsNullOrEmpty(username)) found.username = username;
            if (!string.IsNullOrEmpty(avatar)) found.avatar = avatar;
            found.updatedAt = now;
            activeUid = uid;
            SaveLocked();
        }
        return PublicState();
    }

    internal Dictionary<string, object> Switch(string uid)
    {
        lock (sync)
        {
            if (string.IsNullOrEmpty(uid))
            {
                activeUid = null;
            }
            else
            {
                for (int i = 0; i < items.Count; i++)
                {
                    if (items[i].uid == uid)
                    {
                        activeUid = uid;
                        break;
                    }
                }
            }
            SaveLocked();
        }
        return PublicState();
    }

    internal Dictionary<string, object> Remove(string uid)
    {
        lock (sync)
        {
            for (int i = items.Count - 1; i >= 0; i--)
                if (items[i].uid == uid) items.RemoveAt(i);
            if (activeUid == uid) activeUid = items.Count > 0 ? items[0].uid : null;
            SaveLocked();
        }
        return PublicState();
    }

    static string Str(Dictionary<string, object> o, string k)
    {
        object v;
        return o.TryGetValue(k, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : "";
    }

    static long Num(Dictionary<string, object> o, string k)
    {
        object v;
        if (!o.TryGetValue(k, out v) || v == null) return 0;
        try { return Convert.ToInt64(v, CultureInfo.InvariantCulture); } catch { return 0; }
    }
}

sealed class LoginDialog : Form
{
    const string LoginUrl = "https://account.coolapk.com/auth/login?type=coolapk";
    // 与原版一致：登录窗口用桌面 Chromium UA，避免易盾把鼠标事件误判为触摸
    const string LoginUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
    readonly CoreWebView2Environment env;
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
    readonly Label hint = new Label
    {
        Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleLeft,
        Padding = new Padding(10, 0, 10, 0),
        ForeColor = Color.FromArgb(40, 60, 50),
        BackColor = Color.FromArgb(242, 246, 244),
        Text = "正在启动官方登录窗口…"
    };
    readonly Button reloadBtn = new Button { Text = "重新加载", Dock = DockStyle.Right, Width = 88, Enabled = false };
    readonly Button syncBtn = new Button { Text = "同步凭据", Dock = DockStyle.Right, Width = 88, Enabled = false };
    readonly Timer poll = new Timer { Interval = 1000 };
    readonly Timer navTimeout = new Timer { Interval = 15000 };
    readonly bool selfTest;
    readonly string deviceId;
    bool checking;
    bool completed;
    internal string CapturedCookie { get; private set; }
    internal string CapturedUid { get; private set; }
    internal string CapturedUsername { get; private set; }
    internal string SelfTestResult { get; private set; }

    internal LoginDialog(CoreWebView2Environment environment, bool selfTest = false, string deviceId = null)
    {
        env = environment;
        this.selfTest = selfTest;
        this.deviceId = deviceId ?? "";
        Text = "酷安官方授权登录";
        StartPosition = FormStartPosition.CenterParent;
        ClientSize = new Size(540, 720);
        MinimumSize = new Size(400, 540);
        BackColor = Color.White;
        Font = new Font("Microsoft YaHei UI", 9f);

        var footer = new Panel { Dock = DockStyle.Bottom, Height = 40, BackColor = Color.FromArgb(242, 246, 244) };
        reloadBtn.Click += (s, e) => NavigateToLogin();
        syncBtn.Click += async (s, e) => await InspectCookiesAsync(true);
        footer.Controls.Add(hint);
        footer.Controls.Add(syncBtn);
        footer.Controls.Add(reloadBtn);

        Controls.Add(view);
        Controls.Add(footer);

        Shown += async (s, e) => await StartAsync();
        navTimeout.Tick += (s, e) =>
        {
            navTimeout.Stop();
            if (!IsDisposed) hint.Text = "页面加载较慢，请检查网络，或点击「重新加载」。";
        };
        FormClosing += (s, e) =>
        {
            poll.Stop();
            navTimeout.Stop();
        };
        FormClosed += (s, e) =>
        {
            poll.Dispose();
            navTimeout.Dispose();
        };
        poll.Tick += async (s, e) => await InspectCookiesAsync(false);
    }

    async Task StartAsync()
    {
        try
        {
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            // 关键：登录窗口使用桌面 UA，与 API 请求身份保持一致，避免易盾风控
            core.Settings.UserAgent = LoginUA;
            // 把当前设备 ID 注入登录会话，让酷安把授权与这台"设备"绑定（CDP 方式，SDK 无 SetCookie API）
            if (!string.IsNullOrEmpty(deviceId))
            {
                try
                {
                    await core.CallDevToolsProtocolMethodAsync("Network.enable", "{}");
                    string jsonParams = "{\"name\":\"device_id\",\"value\":\"" +
                        deviceId.Replace("\\", "\\\\").Replace("\"", "\\\"") +
                        "\",\"domain\":\".coolapk.com\",\"path\":\"/\"}";
                    await core.CallDevToolsProtocolMethodAsync("Network.setCookie", jsonParams);
                }
                catch (Exception ex) { /* 注入失败不影响登录本身 */ }
            }
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                if (!string.IsNullOrEmpty(e.Uri)) core.Navigate(e.Uri);
            };
            core.NavigationCompleted += async (s, e) =>
            {
                if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                navTimeout.Stop();
                if (!e.IsSuccess || e.HttpStatusCode >= 400)
                {
                    string reason = e.HttpStatusCode >= 400 ? "HTTP " + e.HttpStatusCode : e.WebErrorStatus.ToString();
                    hint.Text = "登录页加载失败（" + reason + "），请点击「重新加载」。";
                    if (selfTest)
                    {
                        SelfTestResult = "ERR:nav:" + reason;
                        DialogResult = DialogResult.Abort;
                        Close();
                    }
                    return;
                }
                hint.Text = "请在上方扫码或短信登录；完成后会自动同步。";
                if (selfTest)
                {
                    await Task.Delay(1000);
                    if (IsDisposed) return;
                    try
                    {
                        string probe = await core.ExecuteScriptAsync(
                            "(() => JSON.stringify({ title: document.title, h: document.documentElement.scrollHeight, textLen: (document.body.innerText||'').trim().length, hasInput: !!document.getElementById('loginInput'), hasWeui: !!document.querySelector('.weui-form__title') }))()");
                        SelfTestResult = probe;
                        DialogResult = DialogResult.OK;
                        Close();
                    }
                    catch (Exception ex)
                    {
                        SelfTestResult = "ERR:script:" + ex.Message;
                        DialogResult = DialogResult.Abort;
                        Close();
                    }
                    return;
                }
                await InspectCookiesAsync(false);
            };
            reloadBtn.Enabled = true;
            syncBtn.Enabled = true;
            NavigateToLogin();
            poll.Start();
        }
        catch (Exception ex)
        {
            if (selfTest)
            {
                SelfTestResult = "ERR:init:" + ex.Message;
                DialogResult = DialogResult.Abort;
                Close();
                return;
            }
            if (!IsDisposed)
            {
                MessageBox.Show(this, "无法打开登录窗口：" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                DialogResult = DialogResult.Cancel;
                Close();
            }
        }
    }

    void NavigateToLogin()
    {
        if (view.CoreWebView2 == null || IsDisposed) return;
        hint.Text = "正在加载酷安官方登录页…";
        navTimeout.Stop();
        navTimeout.Start();
        view.CoreWebView2.Navigate(LoginUrl);
    }

    async Task InspectCookiesAsync(bool manual)
    {
        if (completed || checking || view.CoreWebView2 == null || IsDisposed) return;
        checking = true;
        try
        {
            var mgr = view.CoreWebView2.CookieManager;
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var urls = new[] { "https://account.coolapk.com", "https://www.coolapk.com", "https://api.coolapk.com", "https://m.coolapk.com" };
            for (int u = 0; u < urls.Length; u++)
            {
                var list = await mgr.GetCookiesAsync(urls[u]);
                for (int i = 0; i < list.Count; i++)
                {
                    var c = list[i];
                    if (!string.IsNullOrEmpty(c.Name) && !string.IsNullOrEmpty(c.Value))
                        map[c.Name] = c.Value;
                }
            }
            string uid, token, sess, uname;
            map.TryGetValue("uid", out uid);
            map.TryGetValue("token", out token);
            map.TryGetValue("SESSID", out sess);
            map.TryGetValue("username", out uname);
            if (!string.IsNullOrEmpty(uid) && uid != "0" && (!string.IsNullOrEmpty(token) || !string.IsNullOrEmpty(sess)))
            {
                completed = true;
                var parts = new List<string>();
                foreach (var kv in map) parts.Add(kv.Key + "=" + kv.Value);
                CapturedCookie = string.Join("; ", parts.ToArray());
                CapturedUid = uid;
                CapturedUsername = string.IsNullOrEmpty(uname) ? "" : Uri.UnescapeDataString(uname.Replace('+', ' '));
                poll.Stop();
                navTimeout.Stop();
                DialogResult = DialogResult.OK;
                Close();
            }
            else if (manual)
            {
                hint.Text = "暂未检测到有效登录凭据，请先完成登录后再点「同步凭据」。";
            }
        }
        catch { }
        finally { checking = false; }
    }
}

sealed class MainWindow : Form
{
    const string LocalHost = "cooapk.local";
    const string StartUrl = "https://" + LocalHost + "/index.html";
    readonly Stopwatch startup;
    readonly bool measure;
    readonly bool dev;
    readonly bool testLogin;
    readonly bool uiTest;
    readonly bool memProfile;
    readonly bool snapshot;
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    readonly Label loading = new Label
    {
        Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleCenter,
        BackColor = Color.FromArgb(245, 247, 246),
        ForeColor = Color.FromArgb(30, 50, 40),
        Font = new Font("Microsoft YaHei UI", 11f),
        Text = "正在启动酷安桌面 (cooapk_web)…"
    };
    readonly string dataDir;
    readonly AccountStore accounts;
    readonly HttpClient http;
    readonly HttpClient imgHttp;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
    CoreWebView2Environment webEnv;
    long firstRenderMs;
    long lastJsHeapBytes = -1;
    long lastDomNodes = -1;
    long lastJsListeners = -1;
    int soakMinutes;
    bool lowMemoryActive;
    bool shuttingDown;
    string stage = "初始化";

    internal MainWindow(Stopwatch clock, bool measure, bool dev, bool testLogin, bool uiTest, int soak, bool memProfile, bool snapshot)
    {
        startup = clock;
        this.measure = measure;
        this.dev = dev;
        this.testLogin = testLogin;
        this.uiTest = uiTest;
        this.soakMinutes = soak;
        this.memProfile = memProfile;
        this.snapshot = snapshot;
        dataDir = ResolveDataDir(measure || testLogin || uiTest || soak > 0 || memProfile || snapshot);
        accounts = new AccountStore(dataDir);

        var handler = new HttpClientHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
            UseCookies = false
        };
        http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(20) };

        var imgHandler = new HttpClientHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
            UseCookies = false
        };
        imgHttp = new HttpClient(imgHandler) { Timeout = TimeSpan.FromSeconds(8) };
        imgHttp.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", Program.CoolapkUA);
        imgHttp.DefaultRequestHeaders.TryAddWithoutValidation("Referer", "https://www.coolapk.com/");

        Text = "酷安 · cooapk_web";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1280, 840);
        MinimumSize = new Size(420, 520);
        BackColor = Color.FromArgb(245, 247, 246);
        Font = new Font("Microsoft YaHei UI", 9f);

        Controls.Add(view);
        Controls.Add(loading);
        loading.BringToFront();

        FormClosing += (s, e) =>
        {
            shuttingDown = true;
            try
            {
                if (lowMemoryActive && view.CoreWebView2 != null) { view.CoreWebView2.Resume(); lowMemoryActive = false; }
            }
            catch { }
        };
        Load += async (s, e) =>
        {
            try { await InitializeAsync(); }
            catch (WebView2RuntimeNotFoundException)
            {
                Fail("未找到 Microsoft Edge WebView2 Evergreen Runtime。请安装 Microsoft Edge WebView2 运行时后重试。", true);
            }
            catch (Exception ex)
            {
                if (!shuttingDown) Fail("无法启动（" + stage + "）：" + ex.Message, true);
            }
        };
    }

    static string ResolveDataDir(bool allowBenchmarkOverride)
    {
        if (allowBenchmarkOverride)
        {
            var bench = Environment.GetEnvironmentVariable("COOAPK_BENCHMARK_DIR");
            if (!string.IsNullOrEmpty(bench))
            {
                Directory.CreateDirectory(bench);
                return Path.GetFullPath(bench);
            }
        }
        // Portable data folder next to exe (same reliable pattern as zhihu_web; avoids AppData ACL conflicts).
        string portable = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
        try
        {
            Directory.CreateDirectory(portable);
            string probe = Path.Combine(portable, ".write-check");
            File.WriteAllText(probe, "ok");
            File.Delete(probe);
            return portable;
        }
        catch { }

        string local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cooapk_web", "data");
        Directory.CreateDirectory(local);
        return local;
    }

    void Log(string line)
    {
        try
        {
            File.AppendAllText(Path.Combine(dataDir, "app.log"),
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff ", CultureInfo.InvariantCulture) + line + Environment.NewLine,
                Encoding.UTF8);
        }
        catch { }
    }

    async Task InitializeAsync()
    {
        stage = "检查前端资源";
        string assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
        if (!File.Exists(Path.Combine(assets, "index.html")))
            throw new FileNotFoundException("找不到随程序发布的 web/index.html。");

        stage = "创建 WebView2 环境";
        string profile = Path.Combine(dataDir, "WebView2");
        Directory.CreateDirectory(profile);
        var options = new CoreWebView2EnvironmentOptions
        {
            AdditionalBrowserArguments = "--disable-features=msEdgeSidebarV2,msWebOOUI,msPdfOOUI --no-first-run --no-default-browser-check"
        };
        webEnv = await CoreWebView2Environment.CreateAsync(null, profile, options);
        if (shuttingDown) return;

        stage = "初始化 WebView2 控件 / " + webEnv.BrowserVersionString;
        await view.EnsureCoreWebView2Async(webEnv);
        if (shuttingDown) return;

        stage = "配置虚拟主机与接口桥";
        var core = view.CoreWebView2;
        core.SetVirtualHostNameToFolderMapping(LocalHost, assets, CoreWebView2HostResourceAccessKind.Allow);
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = true;
        core.Settings.AreDevToolsEnabled = dev;
        core.Settings.AreDefaultContextMenusEnabled = true;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;

        // 低内存模式仅在显式 --mem-profile 评估时启用；
        // 常开会让 Chromium 大幅节流渲染与网络（实测首屏从 6s 劣化到 80s，并导致 Magpie 等捕获工具白屏）。
        if (memProfile)
        {
            try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; }
            catch (Exception ex) { Log("memory_target_level failed: " + ex.Message); }
        }

        // 仅图床需要 CoolMarket UA（规避 HTTP 567）；表情等静态资源不在拦截范围，减少宿主请求压力。
        core.AddWebResourceRequestedFilter("https://image.coolapk.com/*", CoreWebView2WebResourceContext.Image);
        core.AddWebResourceRequestedFilter("http://image.coolapk.com/*", CoreWebView2WebResourceContext.Image);
        core.WebResourceRequested += OnWebResourceRequested;

        core.NavigationStarting += (s, e) =>
        {
            if (e.Uri != null && !e.Uri.StartsWith("https://" + LocalHost + "/", StringComparison.OrdinalIgnoreCase))
                e.Cancel = true;
        };
        core.FrameNavigationStarting += (s, e) => e.Cancel = true;
        core.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
        core.DownloadStarting += (s, e) => e.Cancel = true;
        core.NewWindowRequested += (s, e) =>
        {
            e.Handled = true;
            if (e.IsUserInitiated) OpenExternalUrl(e.Uri);
        };
        core.WebMessageReceived += OnWebMessageReceived;
        core.NavigationCompleted += async (s, e) =>
        {
            if (!e.IsSuccess)
            {
                Fail("本地页面加载失败：" + e.WebErrorStatus, true);
                return;
            }
            firstRenderMs = startup.ElapsedMilliseconds;
            loading.Visible = false;
            view.Focus();
            Log("ready startup_ms=" + firstRenderMs + " webview2=" + webEnv.BrowserVersionString);
            if (measure || soakMinutes > 0)
            {
                try { await RunMeasureAsync(core); }
                catch (Exception ex) { if (!shuttingDown) Fail("测量失败：" + ex.Message, true); }
            }
            else if (testLogin)
            {
                BeginInvoke(new Action(RunLoginSelfTest));
            }
            else if (uiTest)
            {
                BeginInvoke(new Action(() => { RunUiTestAsync(core); }));
            }
            else if (snapshot)
            {
                BeginInvoke(new Action(() => { RunSnapshotAsync(core); }));
            }
        };

        core.Navigate(StartUrl);
    }

    async void OnWebResourceRequested(object sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var deferral = e.GetDeferral();
        bool answered = false;
        try
        {
            string uri = e.Request.Uri;
            if (string.IsNullOrEmpty(uri)) return;
            if (uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
                uri = "https://" + uri.Substring(7);
            using (var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(6)))
            {
                using (var resp = await imgHttp.GetAsync(uri, cts.Token))
                {
                    byte[] bytes = await resp.Content.ReadAsByteArrayAsync();
                    string ct = resp.Content.Headers.ContentType != null
                        ? resp.Content.Headers.ContentType.ToString()
                        : "image/jpeg";
                    e.Response = webEnv.CreateWebResourceResponse(
                        new MemoryStream(bytes),
                        (int)resp.StatusCode,
                        resp.ReasonPhrase ?? "OK",
                        "Content-Type: " + ct + "\r\nCache-Control: public, max-age=86400");
                    answered = true;
                }
            }
        }
        catch
        {
            // 超时或失败时不设置 Response：让 WebView2 走自己的请求，页面宁可个别图片降级，也绝不挂起整体加载。
        }
        finally
        {
            if (!answered) { /* 未设 Response，WebView 回退默认请求 */ }
            deferral.Complete();
        }
    }

    async void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        Dictionary<string, object> msg = null;
        try { msg = json.DeserializeObject(e.WebMessageAsJson) as Dictionary<string, object>; }
        catch { return; }
        if (msg == null) return;

        string external = GetStr(msg, "external");
        if (!string.IsNullOrEmpty(external))
        {
            OpenExternalUrl(external);
            return;
        }

        object idObj;
        msg.TryGetValue("id", out idObj);
        string action = GetStr(msg, "action");
        if (string.IsNullOrEmpty(action) && !string.IsNullOrEmpty(GetStr(msg, "path")))
            action = "api";

        try
        {
            if (action == "api")
            {
                await HandleApiAsync(idObj, msg);
            }
            else if (action == "openExternal")
            {
                OpenExternalUrl(GetStr(msg, "url"));
                Reply(idObj, true, 200, "{}", null);
            }
            else if (action == "authStatus")
            {
                Reply(idObj, true, 200, json.Serialize(accounts.PublicState()), null);
            }
            else if (action == "authLogin")
            {
                HandleAuthLogin(idObj, GetStr(msg, "deviceId"));
            }
            else if (action == "authImportCookie")
            {
                HandleImportCookie(idObj, GetStr(msg, "cookie"), GetStr(msg, "uid"), GetStr(msg, "username"));
            }
            else if (action == "authSwitchAccount")
            {
                var st = accounts.Switch(GetStr(msg, "uid"));
                Reply(idObj, true, 200, json.Serialize(st), null);
            }
            else if (action == "authRemoveAccount")
            {
                var st = accounts.Remove(GetStr(msg, "uid"));
                Reply(idObj, true, 200, json.Serialize(st), null);
            }
            else if (action == "authLogout")
            {
                var st = accounts.Switch(null);
                Reply(idObj, true, 200, json.Serialize(st), null);
            }
            else if (action == "metrics")
            {
                await SampleDomAsync(view.CoreWebView2);
                var snap = CollectMetricsSnapshot();
                Reply(idObj, true, 200, json.Serialize(snap), null);
            }
            else
            {
                Reply(idObj, false, 400, "", "unknown-action");
            }
        }
        catch (Exception ex)
        {
            Reply(idObj, false, 0, "", ex.Message);
        }
    }

    async Task HandleApiAsync(object idObj, Dictionary<string, object> msg)
    {
        string methodName = (GetStr(msg, "method") ?? "GET").ToUpperInvariant();
        if (methodName != "GET" && methodName != "POST")
        {
            Reply(idObj, false, 405, "", "method-not-allowed");
            return;
        }
        string path = GetStr(msg, "path");
        if (string.IsNullOrEmpty(path) || !path.StartsWith("/") || path.Contains("..") || path.IndexOf('\r') >= 0 || path.IndexOf('\n') >= 0)
        {
            Reply(idObj, false, 400, "", "invalid-path");
            return;
        }
        string origin = GetStr(msg, "origin");
        if (origin != "https://api2.coolapk.com") origin = "https://api.coolapk.com";

        bool guest = false;
        object gObj;
        if (msg.TryGetValue("guest", out gObj) && gObj is bool) guest = (bool)gObj;

        using (var req = new HttpRequestMessage(methodName == "POST" ? HttpMethod.Post : HttpMethod.Get, origin + path))
        {
            object hdrObj;
            if (msg.TryGetValue("headers", out hdrObj))
            {
                var hdrs = hdrObj as Dictionary<string, object>;
                if (hdrs != null)
                {
                    foreach (var kv in hdrs)
                    {
                        string k = kv.Key ?? "";
                        string v = kv.Value != null ? Convert.ToString(kv.Value, CultureInfo.InvariantCulture) : "";
                        if (string.IsNullOrEmpty(v)) continue;
                        if (k.Equals("User-Agent", StringComparison.OrdinalIgnoreCase) ||
                            k.StartsWith("X-", StringComparison.OrdinalIgnoreCase))
                        {
                            req.Headers.TryAddWithoutValidation(k, v);
                        }
                    }
                }
            }
            if (!guest)
            {
                string cookie = accounts.ActiveCookie();
                if (!string.IsNullOrEmpty(cookie))
                    req.Headers.TryAddWithoutValidation("Cookie", cookie);
            }
            if (methodName == "POST")
            {
                object formObj;
                var pairs = new List<KeyValuePair<string, string>>();
                if (msg.TryGetValue("form", out formObj))
                {
                    var dict = formObj as Dictionary<string, object>;
                    if (dict != null)
                    {
                        foreach (var kv in dict)
                            pairs.Add(new KeyValuePair<string, string>(kv.Key, kv.Value == null ? "" : Convert.ToString(kv.Value, CultureInfo.InvariantCulture)));
                    }
                }
                req.Content = new FormUrlEncodedContent(pairs);
            }

            using (var resp = await http.SendAsync(req))
            {
                string body = await resp.Content.ReadAsStringAsync();
                Reply(idObj, resp.IsSuccessStatusCode, (int)resp.StatusCode, body, null);
            }
        }
    }

    void HandleAuthLogin(object idObj, string deviceId)
    {
        // Never block inside CoreWebView2.WebMessageReceived with a synchronous modal loop;
        // defer ShowDialog onto the WinForms message loop so child WebView2 renders reliably.
        BeginInvoke(new Action(() =>
        {
            if (shuttingDown || IsDisposed) return;
            using (var dlg = new LoginDialog(webEnv, false, deviceId))
            {
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(dlg.CapturedCookie))
                {
                    var st = accounts.Upsert(dlg.CapturedCookie, dlg.CapturedUid, dlg.CapturedUsername, "");
                    Reply(idObj, true, 200, json.Serialize(st), null);
                }
                else
                {
                    Reply(idObj, false, 0, "", "登录已取消");
                }
            }
        }));
    }

    async Task RunUiTestAsync(CoreWebView2 core)
    {
        // 捕获 JS 运行时错误
        await core.ExecuteScriptAsync(
            "window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)));" +
            "window.addEventListener('unhandledrejection',e=>window.__errs.push('PROMISE:'+String(e.reason)));");

        var routes = new[]
        {
            "coolpic", "digital/pc", "discover/coolgoods", "discover/secondhand",
            "discover/goods", "more/appRank", "topics", "home/hot", "search/all/小米"
        };
        var sb = new StringBuilder();
        foreach (var route in routes)
        {
            await core.ExecuteScriptAsync("location.hash='#" + route + "'");
            await Task.Delay(2600);
            string probe = await core.ExecuteScriptAsync(
                "(() => { const v=document.getElementById('view'); const cards=v.querySelectorAll('.post,.entry-item,.entity-card').length;" +
                "const txt=(v.innerText||'').replace(/\\s+/g,' ').slice(0,120); return cards+'|'+txt; })()");
            probe = (probe ?? "").Trim('"');
            string errs = (await core.ExecuteScriptAsync("JSON.stringify(window.__errs||[])")) ?? "[]";
            sb.AppendLine(route + " -> " + probe + " ERRS=" + errs);
        }
        // 点击测试：进入酷图，程序化点击第一个入口卡片，验证站内路由跳转
        await core.ExecuteScriptAsync("location.hash='#coolpic'");
        await Task.Delay(2600);
        string clickResult = await core.ExecuteScriptAsync(
            "(() => { const el=document.querySelector('.entry-item.clickable'); if(!el) return 'NO_CLICKABLE';" +
            "el.click(); return 'CLICKED'; })()");
        await Task.Delay(2600);
        string afterClick = await core.ExecuteScriptAsync(
            "(() => { const h=location.hash; const v=document.getElementById('view');" +
            "return h+'|'+v.querySelectorAll('.post,.entry-item,.entity-card').length; })()");
        sb.AppendLine("CLICK_TEST -> " + (clickResult ?? "").Trim('"') + " => " + (afterClick ?? "").Trim('"'));

        // 二手分类链路：进入二手 → 点击"手机"分类 → 验证列表页有内容
        await core.ExecuteScriptAsync("location.hash='#discover/secondhand'");
        await Task.Delay(2600);
        string secondhandClick = await core.ExecuteScriptAsync(
            "(() => { const items=[...document.querySelectorAll('.entry-item.clickable')];" +
            "const phone=items.find(e=>e.innerText.includes('手机')&&!e.innerText.includes('配件'));" +
            "if(!phone) return 'NO_PHONE_ENTRY'; phone.click(); return 'CLICKED_PHONE'; })()");
        await Task.Delay(3000);
        string secondhandAfter = await core.ExecuteScriptAsync(
            "(() => { const h=location.hash; const v=document.getElementById('view');" +
            "const txt=(v.innerText||'').replace(/\\s+/g,' ').slice(0,100);" +
            "return h+'|'+v.querySelectorAll('.post,.entry-item,.entity-card').length+'|'+txt; })()");
        sb.AppendLine("SECONDHAND_TEST -> " + (secondhandClick ?? "").Trim('"') + " => " + (secondhandAfter ?? "").Trim('"'));

        // 二级页容器 tab 点击（无 selectedTab 的容器）——保留此测试
        await core.ExecuteScriptAsync("location.hash='#list/V11_DISCOVERY_SECOND_HAND_CATEGORY_LIST'");
        await Task.Delay(2600);
        string tabClick = await core.ExecuteScriptAsync(
            "(() => { const items=[...document.querySelectorAll('.entry-tab-grid .entry-item')];" +
            "const phone=items.find(e=>e.innerText.trim()==='手机');" +
            "if(!phone) return 'NO_PHONE_TAB:'+items.map(e=>e.innerText).join(','); phone.click(); return 'CLICKED_TAB'; })()");
        await Task.Delay(3000);
        string tabAfter = await core.ExecuteScriptAsync(
            "(() => { const h=location.hash; const v=document.getElementById('view');" +
            "const txt=(v.innerText||'').replace(/\\s+/g,' ').slice(0,120);" +
            "return h+'|'+v.querySelectorAll('.post,.entry-item,.entity-card').length+'|'+txt; })()");
        sb.AppendLine("TAB_TEST -> " + (tabClick ?? "").Trim('"') + " => " + (tabAfter ?? "").Trim('"'));

        // 关键测试：直接点二手"手机"入口（带 selectedTab=2），应一步到位显示手机列表，无中间 tab 层
        await core.ExecuteScriptAsync("location.hash='#discover/secondhand'");
        await Task.Delay(2600);
        string directClick = await core.ExecuteScriptAsync(
            "(() => { const items=[...document.querySelectorAll('.entry-item.clickable')];" +
            "const phone=items.find(e=>e.innerText.includes('手机')&&!e.innerText.includes('配件'));" +
            "if(!phone) return 'NO_PHONE'; phone.click(); return 'CLICKED'; })()");
        await Task.Delay(3200);
        string directAfter = await core.ExecuteScriptAsync(
            "(() => { const h=location.hash; const v=document.getElementById('view');" +
            "const tabs=v.querySelectorAll('.entry-tab-grid').length;" +
            "const txt=(v.innerText||'').replace(/\\s+/g,' ').slice(0,100);" +
            "return h+'|tabs='+tabs+'|'+txt; })()");
        sb.AppendLine("DIRECT_TEST -> " + (directClick ?? "").Trim('"') + " => " + (directAfter ?? "").Trim('"'));

        // 评论区专项：游客态应只有“热门评论”一个 tab，且能加载评论
        await core.ExecuteScriptAsync("location.hash='#detail/75283171'");
        await Task.Delay(4000);
        string commentTest = await core.ExecuteScriptAsync(
            "(() => { const tabs=[...document.querySelectorAll('.pill-tab')].map(e=>e.innerText);" +
            "const comments=document.querySelectorAll('.comment-section .post, .comment-section .card.post').length;" +
            "const v=document.getElementById('view'); const txt=(v.innerText||'').replace(/\\s+/g,' ');" +
            "const err=txt.includes('评论接口异常');" +
            "const hot=tabs.filter(t=>t.includes('热门')).length;" +
            "return 'tabs='+JSON.stringify(tabs)+'|hotTab='+hot+'|comments='+comments+'|hasError='+err; })()");
        sb.AppendLine("COMMENT_TEST -> " + (commentTest ?? "").Trim('"'));

        File.WriteAllText(Path.Combine(dataDir, "ui-test.txt"), sb.ToString(), Encoding.UTF8);
        Close();
    }

    /// <summary>用 CDP 截取渲染结果（不受窗口捕获/DirectComposition 影响），并统计页面内容用于白屏判定。</summary>
    async Task RunSnapshotAsync(CoreWebView2 core)
    {
        var sb = new StringBuilder();
        try
        {
            await Task.Delay(6000); // 等首屏数据加载
            string info = await core.ExecuteScriptAsync(
                "(() => { const v=document.getElementById('view'); return JSON.stringify({" +
                "cards: document.querySelectorAll('.post').length," +
                "nodes: document.getElementsByTagName('*').length," +
                "text: (v? v.innerText:'').replace(/\\s+/g,' ').slice(0,80)," +
                "w: innerWidth, h: innerHeight }); })()");
            sb.AppendLine("PAGE_INFO=" + (info ?? "").Trim('"'));

            string shot = await core.CallDevToolsProtocolMethodAsync("Page.captureScreenshot", "{\"format\":\"png\"}");
            var d = json.DeserializeObject(shot) as Dictionary<string, object>;
            object data;
            if (d != null && d.TryGetValue("data", out data) && data != null)
            {
                byte[] png = Convert.FromBase64String(Convert.ToString(data));
                File.WriteAllBytes(Path.Combine(dataDir, "snapshot.png"), png);
                sb.AppendLine("PNG_BYTES=" + png.Length);
            }
            else sb.AppendLine("PNG=FAILED");
        }
        catch (Exception ex)
        {
            sb.AppendLine("ERR=" + ex.Message);
        }
        File.WriteAllText(Path.Combine(dataDir, "snapshot.txt"), sb.ToString(), Encoding.UTF8);
        Close();
    }

    void RunLoginSelfTest()
    {
        try
        {
            using (var dlg = new LoginDialog(webEnv, true))
            {
                dlg.ShowDialog(this);
                File.WriteAllText(Path.Combine(dataDir, "login-test.txt"), dlg.SelfTestResult ?? "NO_RESULT", Encoding.UTF8);
                if (dlg.DialogResult != DialogResult.OK) Environment.ExitCode = 1;
            }
        }
        catch (Exception ex)
        {
            Environment.ExitCode = 1;
            File.WriteAllText(Path.Combine(dataDir, "login-test.txt"), "ERR:" + ex.Message, Encoding.UTF8);
        }
        Close();
    }

    void HandleImportCookie(object idObj, string rawCookie, string uidHint, string userHint)
    {
        string clean = (rawCookie ?? "").Replace("\r", "").Replace("\n", "").Trim();
        if (clean.Length < 10)
        {
            Reply(idObj, false, 400, "", "Cookie 内容为空或过短。");
            return;
        }
        string uid = uidHint;
        string uname = userHint;
        var parts = clean.Split(';');
        for (int i = 0; i < parts.Length; i++)
        {
            int eq = parts[i].IndexOf('=');
            if (eq <= 0) continue;
            string k = parts[i].Substring(0, eq).Trim();
            string v = parts[i].Substring(eq + 1).Trim();
            if (string.IsNullOrEmpty(uid) && k.Equals("uid", StringComparison.OrdinalIgnoreCase)) uid = v;
            if (string.IsNullOrEmpty(uname) && k.Equals("username", StringComparison.OrdinalIgnoreCase))
            {
                try { uname = Uri.UnescapeDataString(v.Replace('+', ' ')); } catch { uname = v; }
            }
        }
        if (string.IsNullOrEmpty(uid))
        {
            Reply(idObj, false, 400, "", "Cookie 中未找到 uid 字段，请确保包含 uid 与 token / SESSID。");
            return;
        }
        var st = accounts.Upsert(clean, uid, uname, "");
        Reply(idObj, true, 200, json.Serialize(st), null);
    }

    void Reply(object idObj, bool ok, int status, string body, string error)
    {
        if (shuttingDown || view.CoreWebView2 == null) return;
        var payload = new Dictionary<string, object>
        {
            { "id", idObj },
            { "ok", ok },
            { "status", status },
            { "body", body ?? "" },
            { "error", error }
        };
        try { view.CoreWebView2.PostWebMessageAsJson(json.Serialize(payload)); }
        catch { }
    }

    static string GetStr(Dictionary<string, object> o, string k)
    {
        object v;
        return o.TryGetValue(k, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : "";
    }

    void OpenExternalUrl(string raw)
    {
        Uri uri;
        if (string.IsNullOrEmpty(raw) || !Uri.TryCreate(raw, UriKind.Absolute, out uri)) return;
        if (uri.Scheme != Uri.UriSchemeHttps || uri.UserInfo.Length != 0) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception ex) { Fail("无法打开默认浏览器：" + ex.Message, false); }
    }

    Dictionary<string, object> CollectMetricsSnapshot()
    {
        var procs = CaptureProcs();
        var totals = MemProbe.Totals(procs);
        long appBytes = DirBytes(AppDomain.CurrentDomain.BaseDirectory, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data"));
        long profileBytes = DirBytes(Path.Combine(dataDir, "WebView2"), null);
        var kinds = new List<object>();
        foreach (var kv in MemProbe.ByKind(procs))
        {
            kinds.Add(new Dictionary<string, object>
            {
                { "kind", kv.Key },
                { "count", kv.Value["count"] },
                { "wsMiB", Math.Round(kv.Value["ws"] / 1048576.0, 2) },
                { "privateWsMiB", Math.Round(kv.Value["privateWs"] / 1048576.0, 2) },
                { "privateBytesMiB", Math.Round(kv.Value["privateBytes"] / 1048576.0, 2) }
            });
        }
        return new Dictionary<string, object>
        {
            { "startupMs", firstRenderMs },
            { "workingSetMiB", Math.Round(totals["ws"] / 1048576.0, 2) },
            { "privateWorkingSetMiB", Math.Round(totals["privateWs"] / 1048576.0, 2) },
            { "privateBytesMiB", Math.Round(totals["privateBytes"] / 1048576.0, 2) },
            { "jsHeapMiB", Math.Round(lastJsHeapBytes / 1048576.0, 2) },
            { "domNodes", lastDomNodes },
            { "jsEventListeners", lastJsListeners },
            { "processes", kinds },
            { "processCount", procs.Count },
            { "appBytes", appBytes },
            { "profileBytes", profileBytes },
            { "webview2Version", webEnv != null ? webEnv.BrowserVersionString : "" },
            { "logicalCpus", Environment.ProcessorCount },
            { "arch", IntPtr.Size == 8 ? "x64" : "x86" },
            { "dataDir", dataDir }
        };
    }

    List<MemProbe.ProcMem> CaptureProcs()
    {
        // 只做轻量采集（WorkingSet/PrivateBytes 走 GetProcessMemoryInfo，单次系统调用），
        // 绝不在此做 QueryWorkingSet 全量页扫描，也绝不用 Task.Run().Result 阻塞 UI 线程。
        int hostPid;
        using (var p = Process.GetCurrentProcess()) hostPid = p.Id;
        var result = new List<MemProbe.ProcMem>();
        result.Add(MemProbe.SampleLight(hostPid, "Host"));
        if (webEnv != null)
        {
            try
            {
                foreach (var info in webEnv.GetProcessInfos())
                {
                    if (info.ProcessId == hostPid) continue;
                    string kind = "WebView2";
                    try
                    {
                        var prop = info.GetType().GetProperty("Kind");
                        if (prop != null && prop.GetValue(info, null) != null)
                            kind = prop.GetValue(info, null).ToString();
                    }
                    catch { }
                    result.Add(MemProbe.SampleLight(info.ProcessId, kind));
                }
            }
            catch (Exception ex) { Log("GetProcessInfos failed: " + ex.Message); }
        }
        return result;
    }

    /// <summary>读取 JS 堆、DOM 节点与事件监听器数量（CDP）。</summary>
    async Task SampleDomAsync(CoreWebView2 core)
    {
        try
        {
            string heap = await core.CallDevToolsProtocolMethodAsync("Runtime.getHeapUsage", "{}");
            var hd = json.DeserializeObject(heap) as Dictionary<string, object>;
            object used;
            if (hd != null && hd.TryGetValue("usedSize", out used))
                long.TryParse(Convert.ToString(used, CultureInfo.InvariantCulture), out lastJsHeapBytes);
        }
        catch { lastJsHeapBytes = -1; }

        try
        {
            string dom = await core.CallDevToolsProtocolMethodAsync("Memory.getDOMCounters", "{}");
            var dd = json.DeserializeObject(dom) as Dictionary<string, object>;
            object v;
            if (dd != null && dd.TryGetValue("nodes", out v))
                long.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture), out lastDomNodes);
            if (dd != null && dd.TryGetValue("jsEventListeners", out v))
                long.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture), out lastJsListeners);
        }
        catch { lastDomNodes = -1; lastJsListeners = -1; }
    }

    string FormatSample(string label, CoreWebView2 core)
    {
        var procs = CaptureProcs();
        var totals = MemProbe.Totals(procs);
        return string.Format(CultureInfo.InvariantCulture,
            "{0},ws_mib={1:F2},private_ws_mib={2:F2},private_bytes_mib={3:F2},js_heap_mib={4:F2},dom_nodes={5},listeners={6},procs={7}",
            label,
            totals["ws"] / 1048576.0,
            totals["privateWs"] / 1048576.0,
            totals["privateBytes"] / 1048576.0,
            lastJsHeapBytes / 1048576.0,
            lastDomNodes, lastJsListeners, procs.Count);
    }

    static long DirBytes(string root, string excludeDir)
    {
        long total = 0;
        try
        {
            if (!Directory.Exists(root)) return 0;
            string excl = excludeDir != null ? Path.GetFullPath(excludeDir).TrimEnd('\\') + "\\" : null;
            var stack = new Stack<string>();
            stack.Push(root);
            while (stack.Count > 0)
            {
                string cur = stack.Pop();
                if (excl != null && (Path.GetFullPath(cur).TrimEnd('\\') + "\\").StartsWith(excl, StringComparison.OrdinalIgnoreCase))
                    continue;
                try
                {
                    var files = Directory.GetFiles(cur);
                    for (int i = 0; i < files.Length; i++)
                        try { total += new FileInfo(files[i]).Length; } catch { }
                    var dirs = Directory.GetDirectories(cur);
                    for (int i = 0; i < dirs.Length; i++) stack.Push(dirs[i]);
                }
                catch { }
            }
        }
        catch { }
        return total;
    }

    async Task RunMeasureAsync(CoreWebView2 core)
    {
        // Wait up to 12s for live Coolapk feed cards AND at least one Coolapk image to load.
        int cards = 0;
        int loadedImgs = 0;
        var waitClock = Stopwatch.StartNew();
        while (waitClock.ElapsedMilliseconds < 12000 && !shuttingDown)
        {
            string res = null;
            bool probed = true;
            try
            {
                res = await core.ExecuteScriptAsync(
                    "(() => { const c = document.querySelectorAll('.post').length; const imgs = Array.from(document.querySelectorAll('.post img')).filter(i => i.complete && i.naturalWidth > 0).length; return c + ':' + imgs; })()");
            }
            catch { probed = false; }
            if (!probed)
            {
                await Task.Delay(500);
                continue;
            }
            res = (res ?? "").Trim('"');
            var parts = res.Split(':');
            if (parts.Length == 2)
            {
                int.TryParse(parts[0], out cards);
                int.TryParse(parts[1], out loadedImgs);
            }
            if (cards >= 3 && loadedImgs >= 1) break;
            await Task.Delay(500);
        }
        if (cards < 1) {
            // 网络偶发失败重试：重新导航一次首页
            Log("feed not ready, retry navigation");
            await TryScriptAsync(core, "location.hash='#home/hot'; location.reload()");
            await Task.Delay(6000);
            try
            {
                string res2 = await core.ExecuteScriptAsync("document.querySelectorAll('.post').length");
                int.TryParse((res2 ?? "0").Trim('"'), out cards);
            }
            catch { }
        }
        if (cards < 1) {
            string txt = "";
            try { txt = await core.ExecuteScriptAsync("document.getElementById('view')?.innerText?.slice(0, 200) || ''"); } catch { }
            throw new InvalidOperationException("信息流未能加载出动态卡片（cards=" + cards + " view=" + txt + "）。");
        }

        var csv = new StringBuilder();
        LogCsv(csv, "phase,ws_mib,private_ws_mib,private_bytes_mib,js_heap_mib,dom_nodes,listeners,procs");

        await SampleDomAsync(core);
        LogCsv(csv, FormatSample("cold_start", core));

        var idleClock = Stopwatch.StartNew();
        await Task.Delay(5000);
        if (shuttingDown) return;
        await SampleDomAsync(core);
        LogCsv(csv, FormatSample("idle_5s", core));

        // 固定浏览路径：优化前后使用完全相同的数据集与操作序列
        string[] path = { "home/hot/month", "discover/coolgoods", "discover/secondhand", "digital/pc", "coolpic", "topics", "home/hot" };
        foreach (var route in path)
        {
            if (shuttingDown) return;
            await TryScriptAsync(core, "location.hash='#" + route + "'");
            await Task.Delay(2500);
            await SampleDomAsync(core);
            LogCsv(csv, FormatSample("nav_" + route.Replace('/', '_'), core));
        }

        // 连续深度滚动（触发分页、图片加载、长列表）
        await TryScriptAsync(core, "location.hash='#home/hot'");
        await Task.Delay(1500);
        for (int i = 0; i < 12 && !shuttingDown; i++)
        {
            await TryScriptAsync(core, "window.scrollTo(0, document.body.scrollHeight)");
            await Task.Delay(1200);
            if (i % 3 == 2)
            {
                await SampleDomAsync(core);
                LogCsv(csv, FormatSample("scroll_" + (i + 1), core));
            }
        }
        await SampleDomAsync(core);
        LogCsv(csv, FormatSample("after_scroll", core));

        // 返回首页
        await TryScriptAsync(core, "location.hash='#home/hot'");
        await Task.Delay(2500);
        await SampleDomAsync(core);
        LogCsv(csv, FormatSample("back_home", core));

        // 最小化 + TrySuspend 挂起评估：仅显式 --mem-profile 模式执行（挂起会隐藏渲染目标，可能影响 Magpie 等缩放工具）
        if (memProfile)
        {
            await ApplyLowMemoryAsync(core, true);
            await Task.Delay(3000);
            LogCsv(csv, FormatSample("minimized_low_mem", core));
            await ApplyLowMemoryAsync(core, false);
            await Task.Delay(2500);
            bool resumed = await TryScriptAsync(core, "1+1");
            if (!resumed) Log("resume check failed");
            await SampleDomAsync(core);
            LogCsv(csv, FormatSample("restored", core));
        }
        else
        {
            LogCsv(csv, FormatSample("low_mem_mode_only", core));
        }

        // 30 分钟级连续浏览
        if (soakMinutes > 0)
        {
            var soakEnd = DateTime.UtcNow.AddMinutes(soakMinutes);
            int cycle = 0;
            string[] soakPath = { "home/hot", "home/hot/month", "discover/coolgoods", "digital/pc", "coolpic", "topics", "search/all/小米" };
            while (DateTime.UtcNow < soakEnd && !shuttingDown)
            {
                cycle++;
                foreach (var route in soakPath)
                {
                    if (shuttingDown || DateTime.UtcNow >= soakEnd) break;
                    await TryScriptAsync(core, "location.hash='#" + route + "'");
                    await Task.Delay(1500);
                    await TryScriptAsync(core, "window.scrollTo(0, document.body.scrollHeight)");
                    await Task.Delay(900);
                }
                await SampleDomAsync(core);
                LogCsv(csv, FormatSample("soak_cycle_" + cycle, core));
            }
        }

        var totalClock = Stopwatch.StartNew();
        var before = CaptureProcs();
        await Task.Delay(5000);
        if (shuttingDown) return;
        var after = CaptureProcs();
        var tb = MemProbe.Totals(before);
        var ta = MemProbe.Totals(after);
        double cpu = 100.0 * (ta["cpuMs"] - tb["cpuMs"]) / Math.Max(1.0, totalClock.Elapsed.TotalMilliseconds) / Environment.ProcessorCount;

        var byKind = new StringBuilder();
        foreach (var kv in MemProbe.ByKind(after))
        {
            byKind.AppendLine(string.Format(CultureInfo.InvariantCulture,
                "kind_{0}: count={1} ws_mib={2:F2} private_ws_mib={3:F2} private_bytes_mib={4:F2}",
                kv.Key, kv.Value["count"], kv.Value["ws"] / 1048576.0,
                kv.Value["privateWs"] / 1048576.0, kv.Value["privateBytes"] / 1048576.0));
        }

        string report = string.Format(CultureInfo.InvariantCulture,
            "startup_ms={0}\r\nfeed_ready_ms={1}\r\ncards_rendered={2}\r\nimages_loaded={3}\r\nworking_set_mib={4:F2}\r\nprivate_ws_mib={5:F2}\r\nprivate_bytes_mib={6:F2}\r\njs_heap_mib={7:F2}\r\ndom_nodes={8}\r\njs_listeners={9}\r\nidle_cpu_pct_machine={10:F3}\r\nwebview2={11}\r\nprocesses_start={12}\r\nprocesses_end={13}\r\n{14}",
            firstRenderMs, firstRenderMs + waitClock.ElapsedMilliseconds, cards, loadedImgs,
            ta["ws"] / 1048576.0, ta["privateWs"] / 1048576.0, ta["privateBytes"] / 1048576.0,
            lastJsHeapBytes / 1048576.0, lastDomNodes, lastJsListeners, Math.Max(0, cpu),
            webEnv.BrowserVersionString, before.Count, after.Count, byKind.ToString());
        File.WriteAllText(Path.Combine(dataDir, "performance.txt"), report, Encoding.UTF8);
        File.WriteAllText(Path.Combine(dataDir, "metrics.csv"), csv.ToString(), Encoding.UTF8);
        Close();
    }

    /// <summary>执行脚本并吞掉异常（页面挂起/正在销毁时不应让测量崩溃）。</summary>
    async Task<bool> TryScriptAsync(CoreWebView2 core, string script)
    {
        if (core == null || shuttingDown) return false;
        try
        {
            await core.ExecuteScriptAsync(script);
            return true;
        }
        catch (Exception ex)
        {
            Log("script failed: " + ex.Message);
            return false;
        }
    }

    /// <summary>CSV 逐行落盘：测量中途崩溃也能保留已采集数据。</summary>
    void LogCsv(StringBuilder csv, string line)
    {
        csv.AppendLine(line);
        try
        {
            File.AppendAllText(Path.Combine(dataDir, "metrics.csv"), line + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    /// <summary>低内存模式：仅设置 MemoryUsageTargetLevel；不再隐藏窗口/挂起，避免影响 Magpie 等缩放工具。</summary>
    async Task ApplyLowMemoryAsync(CoreWebView2 core, bool low)
    {
        try
        {
            if (low)
            {
                core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
                Log("low_memory level=Low");
            }
            else
            {
                core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
                Log("low_memory level=Normal");
            }
        }
        catch (Exception ex) { Log("low_memory failed: " + ex.Message); }
        await Task.FromResult(0);
    }

    void Fail(string message, bool close)
    {
        if (shuttingDown) return;
        Log("ERROR " + message);
        if ((measure || testLogin) && close)
        {
            Environment.ExitCode = 1;
            try
            {
                Directory.CreateDirectory(dataDir);
                File.WriteAllText(Path.Combine(dataDir, "performance-error.txt"), message, Encoding.UTF8);
            }
            catch { }
        }
        else
        {
            MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        if (close) Close();
    }
}
