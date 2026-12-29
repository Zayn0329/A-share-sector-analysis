using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
[assembly: AssemblyTitle("Money 资金监控台")]
[assembly: AssemblyVersion("1.2.4.0")]

class Money {
    static string url;
    static void Open(string suffix = "") {
        try { Process.Start(new ProcessStartInfo(url + suffix) { UseShellExecute = true }); }
        catch { MessageBox.Show("请在浏览器打开 " + url, "Money"); }
    }

    [STAThread]
    static int Main(string[] args) {
        bool test = Array.IndexOf(args, "--test") >= 0;
        bool first;
        using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset,
                test ? null : @"Local\Money.FlowDashboard.Public.Open.v1", out first)) {
            if (!first) { signal.Set(); return 0; }
            string dir = Path.Combine(Path.GetTempPath(), "Money-" + Guid.NewGuid().ToString("N"));
            using (var child = new Process()) {
                bool started = false;
                try {
                    Directory.CreateDirectory(dir);
                    using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                    using (var zip = new ZipArchive(data, ZipArchiveMode.Read))
                        zip.ExtractToDirectory(dir);
                    var info = new ProcessStartInfo(Path.Combine(dir,"node.exe"), "server.js --desktop") {
                        WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true,
                        RedirectStandardInput = true, RedirectStandardOutput = true
                    };
                    info.EnvironmentVariables.Remove("NODE_OPTIONS");
                    info.EnvironmentVariables["MONEY_HOME"] = AppDomain.CurrentDomain.BaseDirectory;
                    child.StartInfo = info;
                    started = child.Start();
                    var line = child.StandardOutput.ReadLineAsync();
                    int port;
                    if (!line.Wait(15000) || !int.TryParse(line.Result, out port) || port < 1 || port > 65535)
                        throw new IOException("本地行情服务启动失败。");
                    url = "http://127.0.0.1:" + port + "/";
                    if (test) {
                        Console.WriteLine(url);
                        Console.Out.Flush();
                        Console.ReadLine();
                        return 0;
                    }
                    Application.EnableVisualStyles();
                    using (var menu = new ContextMenuStrip())
                    using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
                    using (var tray = new NotifyIcon { Text = "Money 资金监控台", Icon = icon, ContextMenuStrip = menu })
                    using (var timer = new System.Windows.Forms.Timer { Interval = 350 }) {
                        menu.Items.Add("打开资金监控台", null, delegate { Open(); });
                        menu.Items.Add("打开副屏盯盘", null, delegate { Open("desk.html"); });
                        menu.Items.Add("市场环境识别", null, delegate { Open("environment.html"); });
                        menu.Items.Add("退出 Money", null, delegate { Application.ExitThread(); });
                        tray.DoubleClick += delegate { Open(); };
                        tray.Visible = true;
                        timer.Tick += delegate {
                            if (child.HasExited) {
                                timer.Stop();
                                MessageBox.Show("行情服务已停止，请重新启动 Money。", "Money");
                                Application.ExitThread();
                            } else if (signal.WaitOne(0)) Open();
                        };
                        timer.Start();
                        Open();
                        Application.Run();
                        tray.Visible = false;
                    }
                    return 0;
                } catch (Exception ex) {
                    if (test) Console.Error.WriteLine(ex);
                    else MessageBox.Show(ex.Message, "Money");
                    return 1;
                } finally {
                    if (started && !child.HasExited) {
                        child.StandardInput.Close();
                        if (!child.WaitForExit(3000)) { child.Kill(); child.WaitForExit(); }
                    }
                    for (int i=0; i<5; i++) {
                        try { if (Directory.Exists(dir)) Directory.Delete(dir,true); break; }
                        catch (IOException) { Thread.Sleep(150); }
                        catch (UnauthorizedAccessException) { break; }
                    }
                }
            }
        }
    }
}
