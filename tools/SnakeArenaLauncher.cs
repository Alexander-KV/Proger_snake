using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class SnakeArenaLauncher
{
    internal const string SiteUrl = "http://127.0.0.1:5173/";

    [STAThread]
    private static void Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        string instance = Digest(Encoding.UTF8.GetBytes(root.ToUpperInvariant())).Substring(0, 16);
        string eventName = @"Local\SnakeArenaStop-" + instance;
        if (args.Contains("--stop"))
        {
            try
            {
                using (EventWaitHandle signal = EventWaitHandle.OpenExisting(eventName))
                    signal.Set();
            }
            catch (WaitHandleCannotBeOpenedException) { }
            return;
        }

        bool openBrowser = !args.Contains("--no-browser");
        using (var mutex = new Mutex(false, @"Local\SnakeArena-" + instance))
        {
            bool acquired;
            try { acquired = mutex.WaitOne(0); }
            catch (AbandonedMutexException) { acquired = true; }
            if (!acquired)
            {
                if (openBrowser)
                {
                    if (Project.HttpStatus(SiteUrl, HttpStatusCode.OK))
                        OpenSite();
                    else
                        MessageBox.Show("Snake Arena уже запускается.", "Snake Arena");
                }
                return;
            }

            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, eventName))
                    RunTray(new Project(root, instance, stop), stop, openBrowser);
            }
            finally { mutex.ReleaseMutex(); }
        }
    }

    private static void RunTray(Project project, EventWaitHandle stop, bool openBrowser)
    {
        using (var context = new ApplicationContext())
        using (var ui = new Control())
        using (var menu = new ContextMenuStrip())
        using (var tray = new NotifyIcon())
        {
            // Создаём дескриптор для обновлений из фонового запуска.
            IntPtr handle = ui.Handle;
            var open = new ToolStripMenuItem("Открыть Snake Arena") { Enabled = false };
            var log = new ToolStripMenuItem("Открыть журнал");
            var exit = new ToolStripMenuItem("Остановить Snake Arena");
            open.Click += (sender, e) => OpenSite();
            log.Click += (sender, e) => OpenFile(project.LogPath);
            exit.Click += (sender, e) =>
            {
                exit.Enabled = false;
                tray.Text = "Snake Arena — остановка";
                stop.Set();
            };
            menu.Items.AddRange(new ToolStripItem[] { open, log, exit });
            tray.Icon = SystemIcons.Application;
            tray.Text = "Snake Arena — запуск";
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += (sender, e) => { if (open.Enabled) OpenSite(); };
            tray.Visible = true;

            Task.Run(() => project.Run(
                status => ui.BeginInvoke(new Action(() => tray.Text = status)),
                () => ui.BeginInvoke(new Action(() =>
                {
                    open.Enabled = true;
                    tray.Text = "Snake Arena — запущена";
                    if (openBrowser && !stop.WaitOne(0)) OpenSite();
                }))
            )).ContinueWith(task =>
            {
                ui.BeginInvoke(new Action(() =>
                {
                    if (task.IsFaulted)
                    {
                        Exception failure = task.Exception.GetBaseException();
                        MessageBox.Show(
                            failure.Message + "\n\nЖурнал запуска\n" + project.LogPath,
                            "Snake Arena", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }
                    tray.Visible = false;
                    context.ExitThread();
                }));
            });
            Application.Run(context);
        }
    }

    private static void OpenSite()
    {
        OpenFile(SiteUrl);
    }

    private static void OpenFile(string target)
    {
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
        catch (Exception failure)
        {
            MessageBox.Show(failure.Message, "Snake Arena");
        }
    }

    internal static string Digest(byte[] bytes)
    {
        using (SHA256 hash = SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
    }
}

internal sealed class Project
{
    private const int BackendPort = 8000;
    private const int FrontendPort = 5173;
    private const string DockerContext = "desktop-linux";
    private const string BackendStart = @"
import sys
from threading import Thread
import uvicorn

server = uvicorn.Server(uvicorn.Config(
    'backend.main:app', host='127.0.0.1', port=8000, proxy_headers=False
))

def wait_for_launcher():
    sys.stdin.buffer.read(1)
    server.should_exit = True

Thread(target=wait_for_launcher, daemon=True).start()
server.run()
";
    private const string FrontendStart = @"
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
process.stdin.once('end', async () => {
  await server.close()
  process.exit(0)
})
process.stdin.resume()
await server.listen()
";

    private readonly string root;
    private readonly string containerLabel;
    private readonly WaitHandle stop;
    private readonly object logLock = new object();
    private string docker;
    internal readonly string LogPath;

    internal Project(string root, string instance, WaitHandle stop)
    {
        this.root = root;
        this.stop = stop;
        containerLabel = "org.snake-arena.launcher=" + instance;
        LogPath = Path.Combine(root, "data", "launcher", "launch.log");
    }

    internal void Run(Action<string> status, Action ready)
    {
        string container = null;
        Process backend = null;
        Process frontend = null;
        try
        {
            RequireFile("package.json");
            RequireFile(Path.Combine("backend", "main.py"));
            Directory.CreateDirectory(Path.GetDirectoryName(LogPath));
            File.WriteAllText(LogPath, "", Encoding.UTF8);
            Log("Запуск проекта");
            RequireFreePort(BackendPort);
            RequireFreePort(FrontendPort);

            string node = FindTool("node.exe");
            string uv = FindTool("uv.exe");
            docker = FindTool("docker.exe");
            status("Snake Arena — зависимости");
            PrepareDependencies(node, uv);

            status("Snake Arena — Docker");
            EnsureDocker();
            RemoveStaleRunner();
            string runnerImage = PrepareRunnerImage();
            string token = RunnerToken();
            var environment = new Dictionary<string, string> {
                { "SNAKE_RUNNER_TOKEN", token },
                { "PYTHONIOENCODING", "utf-8" },
            };
            container = Docker(new[] {
                "run", "--rm", "--detach", "--read-only", "--init",
                "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--memory", "512m", "--pids-limit", "32", "--cpus", "4",
                "--label", containerLabel, "--publish", "127.0.0.1::8765",
                "--env", "SNAKE_RUNNER_TOKEN", runnerImage,
            }, environment);
            if (!Regex.IsMatch(container, @"\A[0-9a-f]{64}\z"))
                throw new InvalidOperationException("Не получен ID контейнера Snake Arena.");
            string endpoint = Docker(new[] { "port", container, "8765/tcp" });
            Match mapping = Regex.Match(endpoint, @"\A127\.0\.0\.1:(\d+)\z");
            if (!mapping.Success)
                throw new InvalidOperationException("Исполнитель Python не получил локальный порт.");
            int runnerPort = int.Parse(mapping.Groups[1].Value);
            environment.Add("SNAKE_RUNNER_PORT", mapping.Groups[1].Value);
            WaitUntil(() => RunnerReady(runnerPort, token), "Исполнитель Python", 20000, null);

            status("Snake Arena — сервер");
            string python = Path.Combine(root, "backend", ".venv", "Scripts", "python.exe");
            backend = StartProcess(python, new[] { "-u", "-c", BackendStart }, environment, true, null);
            WaitUntil(() => HttpStatus("http://127.0.0.1:8000/api/auth/me", HttpStatusCode.Unauthorized),
                "FastAPI", 30000, backend);

            status("Snake Arena — интерфейс");
            frontend = StartProcess(node, new[] { "--input-type=module", "--eval", FrontendStart }, null, true, null);
            WaitUntil(() => HttpStatus(SnakeArenaLauncher.SiteUrl, HttpStatusCode.OK) &&
                HttpStatus(SnakeArenaLauncher.SiteUrl + "api/auth/me", HttpStatusCode.Unauthorized),
                "Vite и прокси API", 30000, frontend);

            Log("Готово " + SnakeArenaLauncher.SiteUrl);
            ready();
            while (!stop.WaitOne(300))
            {
                if (backend.HasExited || frontend.HasExited)
                    throw new InvalidOperationException("Один из серверов Snake Arena остановился.");
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception failure)
        {
            Log(failure.ToString());
            throw;
        }
        finally
        {
            StopService(frontend);
            StopService(backend);
            if (container != null && Regex.IsMatch(container, @"\A[0-9a-f]{64}\z"))
            {
                try { Docker(new[] { "stop", "--timeout", "2", container }, cleanup: true); }
                catch (Exception failure) { Log(failure.Message); }
            }
            Log("Остановка завершена");
        }
    }

    private void PrepareDependencies(string node, string uv)
    {
        string modules = Path.Combine(root, "node_modules");
        string installedLock = Path.Combine(modules, ".package-lock.json");
        if (!File.Exists(Path.Combine(modules, "vite", "bin", "vite.js")) ||
            File.GetLastWriteTimeUtc(Path.Combine(root, "package-lock.json")) > File.GetLastWriteTimeUtc(installedLock))
        {
            if (Directory.Exists(modules) && (File.GetAttributes(modules) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Для установки зависимостей нужен локальный каталог node_modules.");
            string npm = Path.Combine(Path.GetDirectoryName(node), "node_modules", "npm", "bin", "npm-cli.js");
            if (!File.Exists(npm))
                throw new InvalidOperationException("Установите Node.js вместе с npm.");
            Command(node, new[] { npm, "ci", "--no-audit", "--no-fund" }, null, 300000);
        }
        Command(uv, new[] { "sync", "--project", "backend", "--locked" }, null, 300000);
    }

    private void EnsureDocker()
    {
        if (DockerReady()) return;
        Command(docker, new[] { "desktop", "start", "--detach" }, null, 30000);
        WaitUntil(DockerReady, "Docker Desktop с Linux-контейнерами", 120000, null);
    }

    private bool DockerReady()
    {
        try { return Docker(new[] { "info", "--format", "{{.OSType}}" }, timeout: 5000) == "linux"; }
        catch (InvalidOperationException) { return false; }
    }

    private void RemoveStaleRunner()
    {
        string list = Docker(new[] { "ps", "--all", "--quiet", "--filter", "label=" + containerLabel });
        foreach (string id in list.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            if (Regex.IsMatch(id, @"\A[0-9a-f]{12,64}\z"))
                Docker(new[] { "stop", "--timeout", "2", id });
    }

    private string PrepareRunnerImage()
    {
        string directory = Path.Combine(root, "backend", "training");
        string[] sources = { "Dockerfile", "bots.py", "geometry.py", "neural_policy.py", "protocol.py", "runner.py", "worker.py" };
        string hashes = string.Join("\n", sources.Select(name =>
            SnakeArenaLauncher.Digest(File.ReadAllBytes(Path.Combine(directory, name)))));
        string image = "snake-arena-runner-local:" +
            SnakeArenaLauncher.Digest(Encoding.UTF8.GetBytes(hashes)).Substring(0, 16);
        try { Docker(new[] { "image", "inspect", "--format", "{{.Id}}", image }); }
        catch (InvalidOperationException)
        {
            Docker(new[] { "build", "--quiet", "--tag", image, directory }, timeout: 300000);
        }
        return image;
    }

    private static string RunnerToken()
    {
        var bytes = new byte[32];
        using (var generator = RandomNumberGenerator.Create()) generator.GetBytes(bytes);
        return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    private static bool RunnerReady(int port, string token)
    {
        using (var client = new TcpClient())
        {
            client.ReceiveTimeout = 1000;
            client.SendTimeout = 1000;
            try
            {
                client.Connect(IPAddress.Loopback, port);
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] message = Encoding.UTF8.GetBytes("{\"ping\":true,\"token\":\"" + token + "\"}\n");
                    stream.Write(message, 0, message.Length);
                    using (var reader = new StreamReader(stream, Encoding.UTF8))
                        return reader.ReadLine() == "{\"ready\":true}";
                }
            }
            catch (SocketException) { return false; }
            catch (IOException) { return false; }
        }
    }

    internal static bool HttpStatus(string url, HttpStatusCode expected)
    {
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.Proxy = null;
        request.Timeout = 1000;
        request.ReadWriteTimeout = 1000;
        request.KeepAlive = false;
        try
        {
            using (var response = (HttpWebResponse)request.GetResponse())
                return response.StatusCode == expected;
        }
        catch (WebException failure)
        {
            using (var response = failure.Response as HttpWebResponse)
                return response != null && response.StatusCode == expected;
        }
    }

    private void WaitUntil(Func<bool> test, string name, int timeout, Process process)
    {
        var clock = Stopwatch.StartNew();
        while (clock.ElapsedMilliseconds < timeout)
        {
            if (stop.WaitOne(0)) throw new OperationCanceledException();
            if (process != null && process.HasExited) break;
            if (test()) return;
            if (stop.WaitOne(250)) throw new OperationCanceledException();
        }
        throw new InvalidOperationException(name + " не запустился.");
    }

    private string Docker(string[] arguments, Dictionary<string, string> environment = null,
        int timeout = 30000, bool cleanup = false)
    {
        return Command(docker, new[] { "--context", DockerContext }.Concat(arguments).ToArray(),
            environment, timeout, cleanup);
    }

    private string Command(string executable, string[] args, Dictionary<string, string> environment,
        int timeout, bool cleanup = false)
    {
        if (!cleanup && stop.WaitOne(0)) throw new OperationCanceledException();
        var output = new StringBuilder();
        using (Process process = StartProcess(executable, args, environment, false, output))
        {
            var clock = Stopwatch.StartNew();
            try
            {
                while (!process.WaitForExit(200))
                {
                    if (!cleanup && stop.WaitOne(0)) throw new OperationCanceledException();
                    if (clock.ElapsedMilliseconds > timeout)
                        throw new InvalidOperationException(Path.GetFileName(executable) + " не завершился вовремя.");
                }
                process.WaitForExit();
                if (process.ExitCode != 0)
                    throw new InvalidOperationException(Path.GetFileName(executable) +
                        " завершился с кодом " + process.ExitCode + ".");
                return output.ToString().Trim();
            }
            finally { if (!process.HasExited) process.Kill(); }
        }
    }

    private Process StartProcess(string executable, string[] args, Dictionary<string, string> environment,
        bool redirectInput, StringBuilder output)
    {
        string name = Path.GetFileName(executable);
        var info = new ProcessStartInfo(executable, string.Join(" ", args.Select(QuoteArgument)))
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = redirectInput,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        if (environment != null)
            foreach (var pair in environment) info.EnvironmentVariables[pair.Key] = pair.Value;
        var process = new Process { StartInfo = info };
        process.OutputDataReceived += (sender, e) =>
        {
            if (e.Data == null) return;
            if (output != null) output.AppendLine(e.Data);
            Log(name + "  " + e.Data);
        };
        process.ErrorDataReceived += (sender, e) => { if (e.Data != null) Log(name + "  " + e.Data); };
        Log("Запуск " + name);
        process.Start();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        return process;
    }

    private void StopService(Process process)
    {
        if (process == null) return;
        using (process)
        {
            try
            {
                if (process.HasExited) return;
                process.StandardInput.Close();
                if (!process.WaitForExit(7000))
                {
                    process.Kill();
                    process.WaitForExit(2000);
                }
            }
            catch (Exception failure) { Log(failure.Message); }
        }
    }

    private static string QuoteArgument(string value)
    {
        return "\"" + Regex.Replace(value, @"(\\*)(""|$)", match =>
        {
            string slashes = match.Groups[1].Value;
            return slashes + slashes + (match.Groups[2].Value.Length == 0 ? "" : "\\\"");
        }) + "\"";
    }

    private static string FindTool(string file)
    {
        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string directory in path.Split(Path.PathSeparator))
        {
            if (string.IsNullOrWhiteSpace(directory)) continue;
            string candidate = Path.Combine(directory.Trim().Trim('"'), file);
            if (File.Exists(candidate)) return candidate;
        }
        throw new FileNotFoundException("Команда " + file + " не найдена в PATH.");
    }

    private static void RequireFreePort(int port)
    {
        var listener = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
        try { listener.Start(); }
        catch (SocketException)
        {
            throw new InvalidOperationException("Локальный порт " + port + " уже занят.");
        }
        finally { listener.Stop(); }
    }

    private void RequireFile(string path)
    {
        if (!File.Exists(Path.Combine(root, path)))
            throw new FileNotFoundException("Поместите SnakeArena.exe в корень проекта Snake Arena.");
    }

    private void Log(string message)
    {
        if (!Directory.Exists(Path.GetDirectoryName(LogPath))) return;
        lock (logLock)
            File.AppendAllText(LogPath, DateTime.Now.ToString("HH:mm:ss") + "  " + message + Environment.NewLine);
    }
}
