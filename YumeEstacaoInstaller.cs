using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class YumeEstacaoInstaller
{
    private static readonly string InstallFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Yume Estacao");
    private static readonly string AppPath = Path.Combine(InstallFolder, "Yume Estação.exe");

    private static void Extract(string resource, string relativePath)
    {
        string destination = Path.Combine(InstallFolder, relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(destination));
        using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
        {
            if (input == null) throw new InvalidOperationException("Arquivo do instalador ausente: " + resource);
            using (var output = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.None))
                input.CopyTo(output);
        }
    }

    private static void CreateStartMenuShortcut()
    {
        string menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs");
        Directory.CreateDirectory(menu);
        Type type = Type.GetTypeFromProgID("WScript.Shell");
        if (type == null) return;
        dynamic shell = Activator.CreateInstance(type);
        dynamic shortcut = shell.CreateShortcut(Path.Combine(menu, "Yume Estação.lnk"));
        shortcut.TargetPath = AppPath;
        shortcut.WorkingDirectory = InstallFolder;
        shortcut.IconLocation = Path.Combine(InstallFolder, "yume.ico");
        shortcut.Description = "Pedidos e impressão automática da Yume";
        shortcut.Save();
    }

    private static void Install()
    {
        bool stationStopped;
        using (new Mutex(false, @"Local\YumeEstacaoOnline", out stationStopped))
        {
            if (!stationStopped) throw new IOException("Encerre a versão antiga da Yume Estação pelo ícone perto do relógio do Windows antes de atualizar.");
        }
        Directory.CreateDirectory(InstallFolder);
        if (File.Exists(AppPath))
        {
            try { using (File.Open(AppPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
            catch (IOException) { throw new IOException("A Yume Estação já está aberta. Encerre-a pelo ícone perto do relógio do Windows e execute o instalador novamente."); }
        }

        Extract("YumePayload.Launcher", "Yume Estação.exe");
        Extract("YumePayload.Station", "station.ps1");
        Extract("YumePayload.Printer", "print-job.ps1");
        Extract("YumePayload.Icon", "yume.ico");
        Extract("YumePayload.LogoHorizontal", Path.Combine("public", "assets", "logo-horizontal.png"));
        Extract("YumePayload.LogoPerfil", Path.Combine("public", "assets", "logo-perfil.png"));

        using (RegistryKey run = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))
            run.SetValue("YumeEstacao", "\"" + AppPath + "\" /autostart", RegistryValueKind.String);
        try { CreateStartMenuShortcut(); } catch { /* O início automático independe do atalho. */ }
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var form = new Form {
            Text = "Instalar Yume Estação", Width = 520, Height = 300,
            MinimumSize = new Size(520, 300), MaximumSize = new Size(520, 300),
            StartPosition = FormStartPosition.CenterScreen,
            Font = new Font("Segoe UI", 10), BackColor = Color.FromArgb(247, 247, 243)
        };
        try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        var title = new Label {
            Text = "Yume Estação", Location = new Point(28, 25), Size = new Size(445, 45),
            Font = new Font("Segoe UI", 21, FontStyle.Bold), ForeColor = Color.FromArgb(31, 50, 38)
        };
        var description = new Label {
            Text = "Instala a estação de impressão neste Windows. Ela inicia com sua conta, permanece perto do relógio e conecta automaticamente após a primeira entrada com a senha do painel.",
            Location = new Point(30, 82), Size = new Size(440, 72), ForeColor = Color.FromArgb(78, 88, 78)
        };
        var status = new Label {
            Text = "A impressora precisa estar instalada no Windows.",
            Location = new Point(30, 165), Size = new Size(445, 25), ForeColor = Color.FromArgb(80, 107, 82)
        };
        var install = new Button {
            Text = "Instalar e abrir", Location = new Point(30, 207), Size = new Size(190, 38),
            FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(40, 65, 47), ForeColor = Color.White
        };
        install.Click += (sender, args) => {
            install.Enabled = false;
            status.Text = "Instalando...";
            try {
                Install();
                Process.Start(new ProcessStartInfo(AppPath) { UseShellExecute = true, WorkingDirectory = InstallFolder });
                MessageBox.Show("Yume Estação instalada. Entre uma vez com a senha do painel e marque a conexão automática. Depois, ela continuará na bandeja e iniciará com o Windows.",
                    "Instalação concluída", MessageBoxButtons.OK, MessageBoxIcon.Information);
                form.Close();
            } catch (Exception error) {
                status.Text = "Não foi possível concluir a instalação.";
                MessageBox.Show(error.Message, "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Error);
                install.Enabled = true;
            }
        };
        form.Controls.AddRange(new Control[] { title, description, status, install });
        Application.Run(form);
    }
}
