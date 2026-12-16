using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

public sealed class FileEntry { public string name; public long size; public string sha256; }
public sealed class Plan {
  public int schemaVersion; public string token; public string mode; public string scope; public string operation; public int parentPid;
  public string program; public string executable; public string workspace; public string stage;
  public string candidate; public FileEntry artifact; public FileEntry helper;
  public FileEntry[] previous; public FileEntry[] next; public string[] args;
}

public static class Program {
  [StructLayout(LayoutKind.Sequential)] struct FileInfo {
    public uint attributes; public System.Runtime.InteropServices.ComTypes.FILETIME created, accessed, written;
    public uint volume, sizeHigh, sizeLow, links, indexHigh, indexLow;
  }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInfo info);
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024, RecursionLimit = 32 };
  static void Require(bool value) { if (!value) throw new InvalidOperationException("UPDATE_INSTALL_TARGET_UNSAFE"); }
  static string ReadLine(TextReader input, int limit) {
    StringBuilder result = new StringBuilder();
    while (true) {
      int value = input.Read();
      if (value < 0) throw new EndOfStreamException();
      if (value == '\n') return result.ToString().TrimEnd('\r');
      Require(result.Length < limit); result.Append((char)value);
    }
  }
  // Use extended paths only for filesystem I/O. Validate and compare ordinary paths from the plan.
  static string FileSystemPath(string filename) {
    Require(!filename.StartsWith(@"\\?\", StringComparison.Ordinal) && !filename.StartsWith(@"\\.\", StringComparison.Ordinal));
    return filename.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + filename.Substring(2) : @"\\?\" + filename;
  }
  static void SafePath(string filename) {
    Require(Path.IsPathRooted(filename) && Path.GetFullPath(filename) == filename);
    string current = filename;
    while (true) {
      string diskPath = FileSystemPath(current);
      try { Require((File.GetAttributes(diskPath) & FileAttributes.ReparsePoint) == 0); }
      catch (FileNotFoundException) {}
      catch (DirectoryNotFoundException) {}
      string parent = Path.GetDirectoryName(current);
      if (String.IsNullOrEmpty(parent) || parent == current) break;
      current = parent;
    }
  }
  static string Digest(Stream stream) {
    using (SHA256 algorithm = SHA256.Create()) return BitConverter.ToString(algorithm.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
  }
  sealed class DirectoryLease : IDisposable {
    readonly List<SafeFileHandle> handles = new List<SafeFileHandle>();
    readonly HashSet<string> pinned = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    public void Pin(string directory) {
      SafePath(directory);
      string parent = Path.GetDirectoryName(directory);
      if (!String.IsNullOrEmpty(parent) && parent != directory) Pin(parent);
      if (!pinned.Add(directory)) return;
      SafeFileHandle handle = CreateFile(FileSystemPath(directory), 0, 3, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
      handles.Add(handle);
      FileInfo info = new FileInfo();
      Require(!handle.IsInvalid && GetFileInformationByHandle(handle, out info) && (info.attributes & 0x400) == 0);
    }
    public void Dispose() { foreach (SafeFileHandle handle in handles) handle.Dispose(); }
  }
  static FileStream Verified(string filename, FileEntry expected) {
    SafePath(filename);
    FileStream stream = new FileStream(FileSystemPath(filename), FileMode.Open, FileAccess.Read, FileShare.Read);
    try {
      FileInfo info; Require(GetFileInformationByHandle(stream.SafeFileHandle, out info) && info.links == 1);
      Require(stream.Length == expected.size && Digest(stream) == expected.sha256);
      stream.Position = 0; return stream;
    } catch { stream.Dispose(); throw; }
  }
  static void VerifyTree(string directory, FileEntry[] expected) {
    SafePath(directory); Require(Directory.Exists(FileSystemPath(directory)) && expected != null && expected.Length > 0 && expected.Length < 65535);
    Dictionary<string, FileEntry> entries = new Dictionary<string, FileEntry>(StringComparer.OrdinalIgnoreCase);
    foreach (FileEntry entry in expected) {
      Require(!String.IsNullOrEmpty(entry.name) && !entry.name.Contains("\\") && !entry.name.Contains(":") &&
        entry.name.Split('/').All(part => part != "" && part != "." && part != ".." && part.TrimEnd(' ', '.') == part));
      entries.Add(entry.name, entry);
    }
    Stack<string> pending = new Stack<string>(); pending.Push(directory);
    int count = 0;
    while (pending.Count > 0) {
      string current = pending.Pop();
      foreach (FileSystemInfo child in new DirectoryInfo(FileSystemPath(current)).EnumerateFileSystemInfos()) {
        string filename = Path.Combine(current, child.Name);
        SafePath(filename);
        if (Directory.Exists(FileSystemPath(filename))) pending.Push(filename);
        else {
          string relative = filename.Substring(directory.Length + 1).Replace('\\', '/');
          FileEntry expectedFile; Require(entries.TryGetValue(relative, out expectedFile));
          using (Verified(filename, expectedFile)) {} count++;
        }
      }
    }
    Require(count == entries.Count);
  }
  static string Quote(string value) {
    StringBuilder result = new StringBuilder("\""); int slashes = 0;
    foreach (char character in value) {
      if (character == '\\') { slashes++; continue; }
      if (character == '"') { result.Append('\\', slashes * 2 + 1); result.Append('"'); slashes = 0; continue; }
      result.Append('\\', slashes); slashes = 0; result.Append(character);
    }
    result.Append('\\', slashes * 2); result.Append('"'); return result.ToString();
  }
  static void Receipt(Plan plan, string name, string phase) {
    SafePath(plan.workspace);
    byte[] bytes = Encoding.UTF8.GetBytes(Json.Serialize(new { schemaVersion = 1, token = plan.token, phase = phase }));
    using (FileStream stream = new FileStream(FileSystemPath(Path.Combine(plan.workspace, name)), FileMode.CreateNew, FileAccess.Write, FileShare.Read)) {
      stream.Write(bytes, 0, bytes.Length); stream.Flush(true);
    }
  }
  static void Reply(TextWriter output, Plan plan, string phase) { output.WriteLine(Json.Serialize(new { token = plan.token, phase = phase })); output.Flush(); }
  static void WaitForProgramExit(Plan plan) {
    Stopwatch elapsed = Stopwatch.StartNew();
    while (true) {
      Process[] processes = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(plan.executable));
      bool running = false;
      foreach (Process process in processes) using (process) { if (!process.HasExited) running = true; }
      if (!running) return;
      Require(elapsed.ElapsedMilliseconds < 30000);
      Thread.Sleep(100);
    }
  }
  static void Validate(Plan plan, bool contents) {
    Require(plan.schemaVersion == 1 && Guid.Parse(plan.token).ToString() == plan.token);
    Require(plan.mode == "nsis" || plan.mode == "portable-zip");
    Require(plan.operation == "install" || plan.operation == "guard");
    Require(plan.mode == "nsis" ? plan.scope == "user" || plan.scope == "machine" : plan.scope == null);
    foreach (string filename in new[] { plan.program, plan.executable, plan.workspace, plan.candidate }) SafePath(filename);
    Require(Path.GetFileName(plan.workspace) == ".vapicore-windows-install" &&
      plan.executable == Path.Combine(plan.program, "VapiCore.exe") &&
      plan.candidate == Path.Combine(plan.workspace, plan.mode == "nsis" ? "candidate.exe" : "candidate.zip"));
    Require(plan.args != null && plan.args.Length <= 128 && plan.args.All(value => value != null && value.Length < 32761 && value.IndexOf('\0') < 0));
    if (!contents) return;
    if (plan.mode == "portable-zip") {
      SafePath(plan.stage);
      Require(Path.GetDirectoryName(plan.stage) == Path.GetDirectoryName(plan.program) &&
        Path.GetFileName(plan.stage) == ".vapicore-stage-" + plan.token &&
        !Directory.Exists(FileSystemPath(Path.Combine(plan.stage, "previous"))));
      VerifyTree(plan.program, plan.previous); VerifyTree(Path.Combine(plan.stage, "next"), plan.next);
    } else {
      Require(plan.previous != null && plan.previous.Length == 2 && plan.previous[0].name == "VapiCore.exe" && plan.previous[1].name == "resources/vapicore-installation.json");
      foreach (FileEntry entry in plan.previous) using (Verified(Path.Combine(plan.program, entry.name.Replace('/', '\\')), entry)) {}
    }
  }
  public static int Main() {
    UTF8Encoding utf8 = new UTF8Encoding(false, true);
    try {
      using (StreamReader input = new StreamReader(Console.OpenStandardInput(), utf8, false))
      using (StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), utf8))
        return Run(input, output);
    } catch (IOException) { return 1; }
  }
  static int Run(TextReader input, TextWriter output) {
    Plan plan = null; bool committed = false; bool held = false; Mutex mutex = null;
    try {
      plan = Json.Deserialize<Plan>(ReadLine(input, 16 * 1024 * 1024)); Validate(plan, false);
      using (Process parent = Process.GetProcessById(plan.parentPid)) {
        IntPtr parentHandle = parent.Handle;
        Require(!parent.HasExited && String.Equals(parent.MainModule.FileName, plan.executable, StringComparison.OrdinalIgnoreCase));
        string container = Path.GetDirectoryName(plan.program);
        using (DirectoryLease directories = new DirectoryLease())
        using (SafeFileHandle parentDirectory = CreateFile(FileSystemPath(container), 0, 3, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {
          directories.Pin(container);
          directories.Pin(plan.operation == "install" ? plan.workspace : Path.GetDirectoryName(plan.workspace));
          FileInfo identity = new FileInfo(); Require(!parentDirectory.IsInvalid && GetFileInformationByHandle(parentDirectory, out identity));
          mutex = new Mutex(false, "Global\\VapiCore-Update-" + identity.volume.ToString("x") + "-" + identity.indexHigh.ToString("x") + "-" + identity.indexLow.ToString("x"));
          try { held = mutex.WaitOne(0); } catch (AbandonedMutexException) { held = true; }
          Require(held);
          if (plan.operation == "guard") {
            Reply(output, plan, "ready");
            Require(ReadLine(input, 128) == "release:" + plan.token);
            return 0;
          }
          if (plan.stage != null) directories.Pin(plan.stage);
          Validate(plan, true);
          using (FileStream candidate = Verified(plan.candidate, plan.artifact)) {
            Reply(output, plan, "ready");
            Require(ReadLine(input, 128) == "commit:" + plan.token);
            Receipt(plan, "activated.json", "activated"); committed = true; Reply(output, plan, "committed");
            Require(parent.WaitForExit(120000));
            WaitForProgramExit(plan);
            Validate(plan, true);
            if (plan.mode == "portable-zip") {
              string program = FileSystemPath(plan.program), previous = FileSystemPath(Path.Combine(plan.stage, "previous"));
              Directory.Move(program, previous);
              try { Directory.Move(FileSystemPath(Path.Combine(plan.stage, "next")), program); }
              catch { if (!Directory.Exists(program)) Directory.Move(previous, program); throw; }
              VerifyTree(plan.program, plan.next);
            } else {
              string arguments = "--updated /S " + (plan.scope == "machine" ? "/allusers" : "/currentuser") + " /D=" + plan.program;
              ProcessStartInfo start = new ProcessStartInfo(plan.candidate, arguments) { UseShellExecute = true, WorkingDirectory = plan.workspace };
              using (Process installer = Process.Start(start)) {
                Require(installer != null && installer.WaitForExit(900000) && installer.ExitCode == 0);
              }
            }
            Receipt(plan, "installed.json", "installed");
          }
          SafePath(plan.executable);
          Environment.SetEnvironmentVariable("ELECTRON_RUN_AS_NODE", null);
          ProcessStartInfo restart = new ProcessStartInfo(plan.executable, String.Join(" ", plan.args.Select(Quote))) { UseShellExecute = true, WorkingDirectory = plan.program };
          using (Process next = Process.Start(restart)) { Require(next != null); }
        }
      }
      return 0;
    } catch {
      if (committed && plan != null) { try { Receipt(plan, "failed.json", "failed"); } catch {} }
      if (plan != null) { try { Reply(output, plan, "failed"); } catch {} }
      return 1;
    } finally { if (held && mutex != null) mutex.ReleaseMutex(); if (mutex != null) mutex.Dispose(); }
  }
}
