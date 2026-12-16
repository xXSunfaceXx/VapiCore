/* Pinentry talks directly to this native process. PIN bytes never cross Electron
 * IPC/stdout, no cache option is enabled, no shell or temporary secret file. */
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include "database-pinentry.h"
#include <openssl/crypto.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <wchar.h>
#ifdef _WIN32
#include <windows.h>
typedef struct { HANDLE input, output, process, job; ULONGLONG deadline; } channel;
static int available(const char *file) {
  wchar_t wide[4096];
  if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, file, -1, wide, 4096)) return 0;
  DWORD flags=GetFileAttributesW(wide);
  return flags!=INVALID_FILE_ATTRIBUTES && !(flags&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT));
}
#else
#include <unistd.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <poll.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <time.h>
#ifdef __linux__
#include <sys/prctl.h>
#include <glib.h>
#elif defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#endif
typedef struct { int input, output; pid_t process; int64_t deadline; } channel;
static volatile sig_atomic_t interrupted=0;
static void interrupt_dialog(int signal_number) { (void)signal_number;interrupted=1; }
static int available(const char *file) {
  struct stat st;
  return stat(file,&st)==0 && S_ISREG(st.st_mode) && access(file,X_OK)==0;
}
static int64_t milliseconds(void) {
  struct timespec now;
  if (clock_gettime(CLOCK_MONOTONIC,&now)!=0) return 0;
  return (int64_t)now.tv_sec*1000+now.tv_nsec/1000000;
}
#endif
int vp_pinentry_find(const char *helper, char *out, size_t capacity) {
#ifdef __linux__
  // The host-built sibling and system programs may use libraries outside the Flatpak runtime.
  if (access("/.flatpak-info", F_OK) == 0) {
    static const char dialog[] = "/app/bin/pinentry-fltk";
    if (sizeof(dialog) <= capacity && available(dialog)) {
      memcpy(out, dialog, sizeof(dialog));
      return 1;
    }
    if (capacity) out[0] = 0;
    return 0;
  }
#endif
  const char *slash=strrchr(helper,'/');
#ifdef _WIN32
  const char *back=strrchr(helper,'\\');
  if (back && (!slash || back>slash)) slash=back;
  const char *name="pinentry.exe";
#else
  const char *name="pinentry";
#endif
  if (slash) {
    int n=snprintf(out,capacity,"%.*s/%s",(int)(slash-helper),helper,name);
    if (n>0 && (size_t)n<capacity && available(out)) return 1;
  }
#ifdef _WIN32
  const wchar_t *variables[]={L"ProgramFiles",L"ProgramFiles(x86)"};
  for (size_t i=0;i<2;i++) {
    wchar_t wide[2048]; char base[4096];
    DWORD n=GetEnvironmentVariableW(variables[i],wide,2048);
    if (!n || n>=2048 || !WideCharToMultiByte(CP_UTF8,0,wide,-1,base,sizeof(base),NULL,NULL)) continue;
    const char *names[]={"pinentry.exe","pinentry-basic.exe"};
    for (size_t j=0;j<2;j++) {
      int written=snprintf(out,capacity,"%s/GnuPG/bin/%s",base,names[j]);
      if (written>0 && (size_t)written<capacity && available(out)) return 1;
    }
  }
#else
#ifdef __APPLE__
  const char *paths[]={
    "/opt/homebrew/bin/pinentry-mac", "/usr/local/bin/pinentry-mac",
    "/opt/homebrew/bin/pinentry", "/usr/local/bin/pinentry",
    NULL
  };
#else
  const char *paths[]={
    "/usr/bin/pinentry-qt", "/usr/bin/pinentry-gnome3", "/usr/bin/pinentry-gtk-2",
    NULL
  };
#endif
  for (size_t i=0;paths[i];i++) if (strlen(paths[i])<capacity && available(paths[i])) {
    memcpy(out,paths[i],strlen(paths[i])+1); return 1;
  }
#endif
  if (capacity) out[0]=0;
  return 0;
}
static void stop(channel *c) {
#ifdef _WIN32
  if (c->input) CloseHandle(c->input);
  if (c->output) CloseHandle(c->output);
  if (c->job) CloseHandle(c->job); /* KILL_ON_JOB_CLOSE covers helper termination too. */
  if (c->process) { TerminateProcess(c->process,1); WaitForSingleObject(c->process,1000); CloseHandle(c->process); }
#else
  if (c->input>=0) close(c->input);
  if (c->output>=0) close(c->output);
  if (c->process>0) {
    (void)kill(c->process,SIGKILL);
    while (waitpid(c->process,NULL,0)<0 && errno==EINTR) {}
  }
#endif
}
static int start(channel *c, const char *executable) {
#ifdef _WIN32
  SECURITY_ATTRIBUTES sa={sizeof(sa),NULL,TRUE};
  HANDLE child_input=NULL, child_output=NULL, errors=NULL;
  STARTUPINFOW si; PROCESS_INFORMATION pi; wchar_t file[4096],command[4200];
  memset(c,0,sizeof(*c)); memset(&si,0,sizeof(si)); memset(&pi,0,sizeof(pi));
  if (!available(executable) || !MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,executable,-1,file,4096)) return 0;
  if (swprintf(command,4200,L"\"%ls\" --timeout 60",file)<0) return 0;
  c->job=CreateJobObjectW(NULL,NULL);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit; memset(&limit,0,sizeof(limit));
  limit.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!c->job || !SetInformationJobObject(c->job,JobObjectExtendedLimitInformation,&limit,sizeof(limit)) ||
      !CreatePipe(&child_input,&c->input,&sa,0) || !CreatePipe(&c->output,&child_output,&sa,0) ||
      !SetHandleInformation(c->input,HANDLE_FLAG_INHERIT,0) ||
      !SetHandleInformation(c->output,HANDLE_FLAG_INHERIT,0)) goto failed;
  errors=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,NULL);
  if (errors==INVALID_HANDLE_VALUE) { errors=NULL; goto failed; }
  si.cb=sizeof(si); si.dwFlags=STARTF_USESTDHANDLES;
  si.hStdInput=child_input;si.hStdOutput=child_output;si.hStdError=errors;
  if (!CreateProcessW(file,command,NULL,NULL,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED,NULL,NULL,&si,&pi)) goto failed;
  c->process=pi.hProcess;
  if (!AssignProcessToJobObject(c->job,c->process)) { CloseHandle(pi.hThread); goto failed; }
  if (ResumeThread(pi.hThread)==(DWORD)-1) { CloseHandle(pi.hThread); goto failed; }
  CloseHandle(pi.hThread);CloseHandle(child_input);CloseHandle(child_output);CloseHandle(errors);
  c->deadline=GetTickCount64()+70000;
  return 1;
failed:
  if (child_input) CloseHandle(child_input);
  if (child_output) CloseHandle(child_output);
  if (errors) CloseHandle(errors);
  stop(c);return 0;
#else
  int input[2],output[2]; c->input=-1;c->output=-1;c->process=0;
  struct stat expected;
  if (stat(executable,&expected)!=0 || !S_ISREG(expected.st_mode)) return 0;
  if (pipe(input)!=0) return 0;
  if (pipe(output)!=0) { close(input[0]);close(input[1]);return 0; }
  for (size_t i=0;i<2;i++) { (void)fcntl(input[i],F_SETFD,FD_CLOEXEC); (void)fcntl(output[i],F_SETFD,FD_CLOEXEC); }
  pid_t parent=getpid(),pid=fork();
  if (pid==0) {
#ifdef __linux__
    if (prctl(PR_SET_PDEATHSIG,SIGKILL)!=0 || getppid()!=parent) _exit(127);
#else
    (void)parent;
#endif
    int errors=open("/dev/null",O_WRONLY);
    if (errors<0 || dup2(input[0],STDIN_FILENO)<0 || dup2(output[1],STDOUT_FILENO)<0 || dup2(errors,STDERR_FILENO)<0) _exit(127);
    close(errors);close(input[0]);close(input[1]);close(output[0]);close(output[1]);
    struct stat actual;
#ifdef __linux__
    int program=open(executable,O_RDONLY|O_NONBLOCK|O_CLOEXEC);
    if (program<0 || fstat(program,&actual)!=0 || actual.st_dev!=expected.st_dev ||
        actual.st_ino!=expected.st_ino || !S_ISREG(actual.st_mode)) _exit(127);
    // A script interpreter must still be able to read its open script.
    char magic[2];
    if (pread(program,magic,2,0)!=2) _exit(127);
    if (magic[0]=='#' && magic[1]=='!' && fcntl(program,F_SETFD,0)<0) _exit(127);
    char *args[]={(char *)executable,"--timeout","60",NULL};
    extern char **environ;
    fexecve(program,args,environ);
#else
    if (stat(executable,&actual)!=0 || actual.st_dev!=expected.st_dev ||
        actual.st_ino!=expected.st_ino) _exit(127);
    execl(executable,executable,"--timeout","60",(char *)NULL);
#endif
    _exit(127);
  }
  close(input[0]);close(output[1]);
  if (pid<0) { close(input[1]);close(output[0]);return 0; }
  c->input=input[1];c->output=output[0];c->process=pid;c->deadline=milliseconds()+70000;
  return 1;
#endif
}
static int send_bytes(channel *c, const char *bytes, size_t length) {
  size_t sent=0;
  while (sent<length) {
#ifdef _WIN32
    DWORD written=0;
    if (!WriteFile(c->input,bytes+sent,(DWORD)(length-sent),&written,NULL) || !written) return 0;
#else
    ssize_t written=write(c->input,bytes+sent,length-sent);
    if (written<0 && errno==EINTR) continue;
    if (written<=0) return 0;
#endif
    sent+=(size_t)written;
  }
  return 1;
}
static int receive_line(channel *c, char *out, size_t capacity) {
  size_t n=0;
  while (n+1<capacity) {
#ifdef _WIN32
    DWORD pending=0,got=0;
    if (GetTickCount64()>=c->deadline) return VP_PIN_TIMEOUT;
    if (!PeekNamedPipe(c->output,NULL,0,NULL,&pending,NULL)) return VP_PIN_UNAVAILABLE;
    if (!pending) { Sleep(10);continue; }
    if (!ReadFile(c->output,out+n,1,&got,NULL) || got!=1) return VP_PIN_UNAVAILABLE;
#else
    if(interrupted)return VP_PIN_CANCEL;
    int64_t remaining=c->deadline-milliseconds();
    if (remaining<=0) return VP_PIN_TIMEOUT;
    struct pollfd descriptor={c->output,POLLIN,0};
    int ready=poll(&descriptor,1,(int)remaining);
    if (ready<0 && errno==EINTR) continue;
    if (!ready) return VP_PIN_TIMEOUT;
    if (ready<0 || read(c->output,out+n,1)!=1) return VP_PIN_UNAVAILABLE;
#endif
    if (out[n]=='\n') { out[n]=0; if (n && out[n-1]=='\r') out[n-1]=0; return VP_PIN_OK; }
    if (!out[n]) return VP_PIN_INVALID;
    n++;
  }
  return VP_PIN_INVALID;
}
static int nibble(unsigned char c) {
  if(c>='0'&&c<='9')return c-'0';
  if(c>='a'&&c<='f')return c-'a'+10;
  if(c>='A'&&c<='F')return c-'A'+10;
  return -1;
}

/* CTAP checks code points and the encoded length after NFC normalization.
 * The native system API validates UTF-8 before we count the leading bytes. */
static int normalize_pin(const char *input, size_t length, char *pin) {
  int bytes = 0;
  if (!length) return VP_PIN_INVALID;
#ifdef _WIN32
  WCHAR wide[256], normalized[512];
  int count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, input, (int)length, wide, 256);
  if (count > 0) {
    count = NormalizeString(NormalizationC, wide, count, normalized, 512);
    if (count > 0)
      bytes = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, normalized, count, pin, 63, NULL, NULL);
  }
  OPENSSL_cleanse(wide, sizeof(wide));
  OPENSSL_cleanse(normalized, sizeof(normalized));
#elif defined(__APPLE__)
  CFStringRef raw = CFStringCreateWithBytes(NULL, (const UInt8 *)input, (CFIndex)length,
                                           kCFStringEncodingUTF8, false);
  if (!raw) return VP_PIN_INVALID;
  CFMutableStringRef normalized = CFStringCreateMutableCopy(NULL, 0, raw);
  CFRelease(raw);
  if (!normalized) return VP_PIN_UNAVAILABLE;
  CFStringNormalize(normalized, kCFStringNormalizationFormC);
  if (CFStringGetCString(normalized, pin, 64, kCFStringEncodingUTF8)) bytes = (int)strlen(pin);
  CFRelease(normalized);
#else
  if (!g_utf8_validate(input, (gssize)length, NULL)) return VP_PIN_INVALID;
  char *normalized = g_utf8_normalize(input, (gssize)length, G_NORMALIZE_NFC);
  if (!normalized) return VP_PIN_INVALID;
  bytes = (int)strlen(normalized);
  if (bytes <= 63) memcpy(pin, normalized, (size_t)bytes);
  OPENSSL_cleanse(normalized, (size_t)bytes);
  g_free(normalized);
#endif
  if (bytes <= 0 || bytes > 63) return VP_PIN_INVALID;
  pin[bytes] = 0;
  int characters = 0;
  for (int i = 0; i < bytes; ++i)
    if (((unsigned char)pin[i] & 0xc0) != 0x80) ++characters;
  return characters >= 4 ? VP_PIN_OK : VP_PIN_INVALID;
}

static int reply(channel *c, char *pin, size_t capacity) {
  char input[256];
  char line[1024]; size_t length=0; int data=0,result=VP_PIN_INVALID;
  for (size_t lines=0;lines<32;lines++) {
    result=receive_line(c,line,sizeof(line));if(result!=VP_PIN_OK)break;
    if (!strcmp(line,"OK") || !strncmp(line,"OK ",3)) {
      if (pin) result = normalize_pin(input, length, pin);
      break;
    }
    if (!strncmp(line,"ERR ",4)) {
      char *end=NULL; unsigned long code=strtoul(line+4,&end,10)&0xffff;
      result=(end!=line+4 && (code==99||code==198))?VP_PIN_CANCEL:code==62?VP_PIN_TIMEOUT:VP_PIN_UNAVAILABLE;
      break;
    }
    if (!strcmp(line,"S PASSWORD_FROM_CACHE")) { result=VP_PIN_INVALID;break; }
    if (line[0]=='#' || !line[0] || !strncmp(line,"S ",2)) { OPENSSL_cleanse(line,sizeof(line));result=VP_PIN_INVALID;continue; }
    if (pin && !strncmp(line,"D ",2) && !data) {
      data=1;
      for (size_t i=2;line[i];i++) {
        unsigned char value=(unsigned char)line[i];
        if(value=='%') {
          if(!line[i+1]||!line[i+2]) { result=VP_PIN_INVALID;goto done; }
          int a=nibble((unsigned char)line[i+1]),b=nibble((unsigned char)line[i+2]);
          if(a<0||b<0) { result=VP_PIN_INVALID;goto done; }
          value=(unsigned char)((a<<4)|b);i+=2;
        }
        if(!value || value=='\r' || value=='\n' || length>=sizeof(input)) { result=VP_PIN_INVALID;goto done; }
        input[length++]=(char)value;
      }
      OPENSSL_cleanse(line,sizeof(line));result=VP_PIN_INVALID;continue;
    }
    result=VP_PIN_INVALID;break;
  }
done:
  OPENSSL_cleanse(input,sizeof(input));
  OPENSSL_cleanse(line,sizeof(line));
  if(result!=VP_PIN_OK && pin)OPENSSL_cleanse(pin,capacity);
  return result;
}
static int command(channel *c,const char *name,const char *value) {
  char out[1000];size_t n=strlen(name);
  if(n>=sizeof(out)-2)return VP_PIN_INVALID;
  memcpy(out,name,n);
  if(value) {
    out[n++]=' ';
    for(size_t i=0;value[i];i++) {
      unsigned char ch=(unsigned char)value[i];
      if(n+4>=sizeof(out))return VP_PIN_INVALID;
      if(ch=='%'||ch=='\n'||ch=='\r') { static const char digits[]="0123456789ABCDEF";out[n++]='%';out[n++]=digits[ch>>4];out[n++]=digits[ch&15]; }
      else out[n++]=(char)ch;
    }
  }
  out[n++]='\n';
  if(!send_bytes(c,out,n))return VP_PIN_UNAVAILABLE;
  return reply(c,NULL,0);
}
int vp_pinentry_request(const char *executable,const vp_pin_text *text,int enrollment,int retries,char *pin,size_t capacity) {
  channel c;int result=VP_PIN_UNAVAILABLE;char description[768];
  if(capacity<64)return VP_PIN_INVALID;
  memset(pin,0,capacity);
  int n=snprintf(description,sizeof(description),"%s\n%s %d",enrollment?text->enroll:text->unlock,text->retries,retries);
  if(n<0||(size_t)n>=sizeof(description))return VP_PIN_INVALID;
#ifndef _WIN32
  struct sigaction handler,previous;memset(&handler,0,sizeof(handler));
  handler.sa_handler=interrupt_dialog;sigemptyset(&handler.sa_mask);interrupted=0;
  if(sigaction(SIGTERM,&handler,&previous)!=0)return VP_PIN_UNAVAILABLE;
#endif
  if(!start(&c,executable)) {
#ifndef _WIN32
    (void)sigaction(SIGTERM,&previous,NULL);
#endif
    return VP_PIN_UNAVAILABLE;
  }
  result=reply(&c,NULL,0);if(result!=VP_PIN_OK)goto done;
#define SEND(name,value) do { result=command(&c,name,value);if(result!=VP_PIN_OK)goto done; } while(0)
  SEND("SETTITLE",text->title);SEND("SETDESC",description);SEND("SETPROMPT",text->prompt);
  SEND("SETOK",text->accept);SEND("SETCANCEL",text->cancel);SEND("SETTIMEOUT","60");
#undef SEND
  if(!send_bytes(&c,"GETPIN\n",7)) { result=VP_PIN_UNAVAILABLE;goto done; }
  result=reply(&c,pin,capacity);
done:
  stop(&c);
#ifndef _WIN32
  (void)sigaction(SIGTERM,&previous,NULL);
#endif
  if(result!=VP_PIN_OK)OPENSSL_cleanse(pin,capacity);
  return result;
}
