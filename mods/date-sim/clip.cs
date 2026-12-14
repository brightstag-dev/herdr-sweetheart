// clip.exe: what a Ctrl+V in the dialogue's text box found on the clipboard, fast (2026-12-13).
// PowerShell with Windows Forms took ~1.2 s to say this, so the image waited that long.
// main.js compiles this once with .NET Framework's csc into .cache/clip-<version>.exe.
//   clip.exe [preview.png]
// Prints "F<tab>path" per copied file, else, when the clipboard holds an image and a path is
// given, saves it there as PNG (the strip's instant preview) and prints "I<tab>path". Nothing
// for anything else.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Threading;
using System.Windows.Forms;

static class Clip {
  // Windows clipboard history and other watchers open the clipboard as it changes: try again.
  static T Retry<T>(Func<T> f) {
    for (int i = 0; ; i++) {
      try { return f(); }
      catch (System.Runtime.InteropServices.ExternalException) { if (i >= 8) throw; Thread.Sleep(25); }
    }
  }

  [STAThread]
  static int Main(string[] args) {
    try {
      if (Retry(() => Clipboard.ContainsFileDropList())) {
        foreach (var f in Retry(() => Clipboard.GetFileDropList())) Console.WriteLine("F\t" + f);
        return 0;
      }
      if (args.Length > 0 && Retry(() => Clipboard.ContainsImage())) {
        using (Image img = Retry(() => Clipboard.GetImage())) {
          if (img == null) return 0;
          img.Save(args[0], ImageFormat.Png);
        }
        Console.WriteLine("I\t" + args[0]);
      }
      return 0;
    } catch (Exception e) {
      Console.Error.WriteLine(e.Message);
      return 1;
    }
  }
}
