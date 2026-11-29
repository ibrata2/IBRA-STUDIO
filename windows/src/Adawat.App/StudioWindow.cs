using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Adawat.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Adawat.App;

/// <summary>
/// IBRA STUDIO's main window: the video editor. The editor is one web page (studio/index.html next to the exe) shown in
/// WebView2; it keeps projects in the web view's own storage under %APPDATA%\IBRA STUDIO\WebView2 and exports MP4 itself.
/// The page asks for the IBMC tools window with a "tools" message.
/// </summary>
public sealed class StudioWindow : Window
{
    private const string Host = "ibra.studio";
    private static StudioWindow? _shared;
    private readonly WebView2 _web = new() { DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 11, 13, 20) };

    /// <summary>Auto captions: the editor sends the timeline's sound as a WAV in pieces; whisper.cpp writes it down.</summary>
    private sealed class SpeechJob(FileStream file, string path, string lang, string model)
    {
        public FileStream File { get; } = file;
        public string Path { get; } = path;
        public string Lang { get; } = lang;
        public string Model { get; } = model;
        public CancellationTokenSource Stop { get; } = new();
    }

    private readonly Dictionary<string, SpeechJob> _speech = [];

    private static string Text(JsonElement root, string name, string fallback) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() ?? fallback : fallback;

    private void SpeechBegin(string id, string lang, string model)
    {
        var folder = Path.Combine(Path.GetTempPath(), "IBRA STUDIO");
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, $"captions-{id}.wav");
        if (model is not ("small" or "medium")) model = "small";
        _speech[id] = new SpeechJob(new FileStream(path, FileMode.Create, FileAccess.Write), path, lang, model);
    }

    private void Tell(object message) => Dispatcher.InvokeAsync(() =>
    {
        try { _web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(message)); } catch (Exception ex) { Log.Write($"studio post: {ex.Message}"); }
    });

    private async Task SpeechRun(string id)
    {
        if (!_speech.TryGetValue(id, out var job)) return;
        job.File.Dispose();
        var outputs = new List<string>();
        try
        {
            var context = new OperationContext(text => Tell(new { cmd = "stt", id, type = "status", text }),
                                               fraction => Tell(new { cmd = "stt", id, type = "progress", value = fraction }), job.Stop.Token);
            var options = new Adawat.Core.Ibra.TranscribeOptions { Spoken = job.Lang, Target = "", Model = job.Model, WriteText = false, WriteSubtitles = true, Burn = false };
            outputs.AddRange(await Adawat.Core.Ibra.Transcription.Run([job.Path], options, context));
            var srt = outputs.FirstOrDefault(o => o.EndsWith(".srt", StringComparison.OrdinalIgnoreCase));
            if (srt == null) throw new AdawatException("No speech was found in this file");
            Tell(new { cmd = "stt", id, type = "done", srt = await File.ReadAllTextAsync(srt) });
        }
        catch (OperationCanceledException) { Tell(new { cmd = "stt", id, type = "error", text = "cancelled" }); }
        catch (Exception ex)
        {
            Log.Write($"studio captions: {ex}");
            Tell(new { cmd = "stt", id, type = "error", text = ex.Message });
        }
        finally
        {
            _speech.Remove(id);
            foreach (var file in outputs.Append(job.Path)) { try { File.Delete(file); } catch { } }
        }
    }

    public static void Present()
    {
        _shared ??= new StudioWindow();
        _shared.Show();
        if (_shared.WindowState == WindowState.Minimized) _shared.WindowState = WindowState.Maximized;
        _shared.Activate();
    }

    private StudioWindow()
    {
        Title = "IBRA STUDIO";
        Width = 1360;
        Height = 860;
        MinWidth = 920;
        MinHeight = 600;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        WindowState = WindowState.Maximized;
        Background = new SolidColorBrush(Color.FromRgb(11, 13, 20));
        Icon = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/Assets/Adawat.ico"));
        Content = _web;
        Loaded += async (_, _) => await Start();
        Closed += (_, _) => { _shared = null; try { _web.Dispose(); } catch { } };
    }

    private async Task Start()
    {
        try
        {
            var page = Path.Combine(AppContext.BaseDirectory, "studio");
            if (!File.Exists(Path.Combine(page, "index.html"))) throw new FileNotFoundException("studio/index.html is missing. Reinstall IBRA STUDIO.");
            var data = Path.Combine(Settings.Folder, "WebView2");
            Directory.CreateDirectory(data);
            var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required");
            var environment = await CoreWebView2Environment.CreateAsync(null, data, options);
            await _web.EnsureCoreWebView2Async(environment);
            var core = _web.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host, page, CoreWebView2HostResourceAccessKind.Allow);
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.WebMessageReceived += (_, e) =>
            {
                try
                {
                    using var message = JsonDocument.Parse(e.WebMessageAsJson);
                    var root = message.RootElement;
                    var command = root.TryGetProperty("cmd", out var c) ? c.GetString() : null;
                    var id = root.TryGetProperty("id", out var i) ? i.GetString() ?? "" : "";
                    switch (command)
                    {
                        case "tools": HomeWindow.Present(); break;
                        case "sttBegin": SpeechBegin(id, Text(root, "lang", "auto"), Text(root, "model", "small")); break;
                        case "sttChunk": if (_speech.TryGetValue(id, out var job)) job.File.Write(Convert.FromBase64String(Text(root, "data", ""))); break;
                        case "sttEnd": _ = SpeechRun(id); break;
                        case "sttCancel": if (_speech.TryGetValue(id, out var running)) running.Stop.Cancel(); break;
                    }
                }
                catch (Exception ex) { Log.Write($"studio message: {ex.Message}"); }
            };
            // Links in the About box open in the user's browser, never inside the editor.
            core.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri.ToString()) { UseShellExecute = true });
            };
            core.PermissionRequested += (_, e) =>
            {
                // Voice-over recording: the editor's own page may use the microphone.
                if (e.PermissionKind == CoreWebView2PermissionKind.Microphone && e.Uri.StartsWith($"https://{Host}/", StringComparison.OrdinalIgnoreCase))
                    e.State = CoreWebView2PermissionState.Allow;
            };
            core.Navigate($"https://{Host}/index.html");
        }
        catch (Exception ex)
        {
            Log.Write($"studio: {ex}");
            Content = new TextBlock
            {
                Text = (L10n.IsArabic
                    ? "تعذّر تشغيل المحرر. تأكد أن Microsoft Edge WebView2 Runtime منصّب على الحاسبة ثم أعد فتح البرنامج.\n\n"
                    : "The editor could not start. Make sure Microsoft Edge WebView2 Runtime is installed, then open the app again.\n\n") + ex.Message,
                Foreground = Brushes.White,
                FontSize = 15,
                TextWrapping = TextWrapping.Wrap,
                TextAlignment = TextAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(40),
            };
        }
    }
}
