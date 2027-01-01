/* GTK's file printer works even when CUPS has no configured queues.
 * The parent prepares the document and owns all user-selected file writes. */
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <gtk/gtkunixprint.h>
#ifdef GDK_WINDOWING_X11
#include <gdk/gdkx.h>
#endif
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

enum { SENT = 0, CANCELLED = 2, BAD_LAYOUT = 3, UNSUPPORTED = 4, FAILED = 5 };

static void attach_parent(GtkWidget *dialog, guint32 xid) {
#ifdef GDK_WINDOWING_X11
  GdkDisplay *display = gtk_widget_get_display(dialog);
  if (xid && GDK_IS_X11_DISPLAY(display)) {
    g_autoptr(GdkWindow) parent = gdk_x11_window_foreign_new_for_display(display, xid);
    if (parent) {
      gtk_widget_realize(dialog);
      gdk_window_set_transient_for(gtk_widget_get_window(dialog), parent);
    }
  }
#else
  (void)dialog;
  (void)xid;
#endif
}

static void set_paper(GtkPrintUnixDialog *dialog, double width, double height, const char *name) {
  g_autoptr(GtkPrintSettings) settings = gtk_print_settings_new();
  g_autoptr(GtkPageSetup) page = gtk_page_setup_new();
  GtkPaperSize *paper = gtk_paper_size_new_custom("vapicore-label", name, width, height, GTK_UNIT_MM);
  gtk_page_setup_set_paper_size(page, paper);
  gtk_print_settings_set_paper_size(settings, paper);
  gtk_paper_size_free(paper);
  gtk_page_setup_set_top_margin(page, 0, GTK_UNIT_MM);
  gtk_page_setup_set_bottom_margin(page, 0, GTK_UNIT_MM);
  gtk_page_setup_set_left_margin(page, 0, GTK_UNIT_MM);
  gtk_page_setup_set_right_margin(page, 0, GTK_UNIT_MM);
  gtk_print_settings_set_scale(settings, 100);
  gtk_print_settings_set_number_up(settings, 1);
  gtk_print_settings_set_n_copies(settings, 1);
  gtk_print_settings_set(settings, GTK_PRINT_SETTINGS_OUTPUT_BASENAME, "VapiCore");
  gtk_print_settings_set(settings, GTK_PRINT_SETTINGS_OUTPUT_FILE_FORMAT, "pdf");
  gtk_print_unix_dialog_set_manual_capabilities(dialog, GTK_PRINT_CAPABILITY_GENERATE_PDF);
  gtk_print_unix_dialog_set_settings(dialog, settings);
  gtk_print_unix_dialog_set_page_setup(dialog, page);
  gtk_print_unix_dialog_set_embed_page_setup(dialog, TRUE);
}

static int file_destination(GtkPrintSettings *settings) {
  /* The GTK dialog has already asked about replacing any existing file.
   * With PDF as the only supported output GTK omits the format selector. */
  const char *format = gtk_print_settings_get(settings, GTK_PRINT_SETTINGS_OUTPUT_FILE_FORMAT);
  const char *uri = gtk_print_settings_get(settings, GTK_PRINT_SETTINGS_OUTPUT_URI);
  if (!uri || (format && g_ascii_strcasecmp(format, "pdf"))) return UNSUPPORTED;
  g_autofree char *host = NULL;
  g_autofree char *path = g_filename_from_uri(uri, &host, NULL);
  if (host || !path || !g_path_is_absolute(path) || !g_utf8_validate(path, -1, NULL))
    return UNSUPPORTED;
  size_t len = strlen(path);
  if (len <= 4 || g_ascii_strcasecmp(path + len - 4, ".pdf")) return UNSUPPORTED;
  for (const char *p = path; *p; p++)
    if (g_ascii_iscntrl(*p)) return UNSUPPORTED;
  return fprintf(stdout, "FILE\n%s", path) > 0 && !fflush(stdout) ? SENT : FAILED;
}

/* Ask only after confirmation. The parent rechecks the session before sending
 * the finished PDF. GTK's backends need a seekable input until send completes. */
static gboolean receive_pdf(int fd) {
  if (fputs("PRINT\n", stdout) == EOF || fflush(stdout)) return FALSE;
  char buf[32768];
  size_t len = 0, n;
  while ((n = fread(buf, 1, sizeof buf, stdin))) {
    len += n;
    if (len > 64 * 1024 * 1024 || write(fd, buf, n) != (ssize_t)n) return FALSE;
  }
  if (ferror(stdin) || len < 10 || pread(fd, buf, 5, 0) != 5 || memcmp(buf, "%PDF-", 5)) return FALSE;
  size_t tail = MIN(len, 32);
  if (pread(fd, buf, tail, len - tail) != (ssize_t)tail) return FALSE;
  while (tail && g_ascii_isspace(buf[tail - 1])) tail--;
  return tail >= 5 && !memcmp(buf + tail - 5, "%%EOF", 5) && lseek(fd, 0, SEEK_SET) == 0;
}

static void sent(GtkPrintJob *job, gpointer result, const GError *error) {
  (void)job;
  *(int *)result = error ? FAILED : SENT;
}

static int submit(GtkPrintUnixDialog *dialog, double width, double height) {
  GtkPrinter *printer = gtk_print_unix_dialog_get_selected_printer(dialog);
  GtkPageSetup *page = gtk_print_unix_dialog_get_page_setup(dialog);
  g_autoptr(GtkPrintSettings) settings = gtk_print_unix_dialog_get_settings(dialog);
  if (!printer || !page || !settings) return FAILED;
  /* The custom paper already has its final orientation. Each requested copy
   * is a separate page, so never reflow, resize or multiply these pages. */
  if (gtk_page_setup_get_orientation(page) != GTK_PAGE_ORIENTATION_PORTRAIT ||
      fabs(gtk_page_setup_get_paper_width(page, GTK_UNIT_MM) - width) > 0.0005 ||
      fabs(gtk_page_setup_get_paper_height(page, GTK_UNIT_MM) - height) > 0.0005 ||
      gtk_print_settings_get_scale(settings) != 100 ||
      gtk_print_settings_get_number_up(settings) != 1 ||
      gtk_print_settings_get_n_copies(settings) != 1 ||
      gtk_print_settings_get_print_pages(settings) != GTK_PRINT_PAGES_ALL ||
      gtk_print_settings_get_page_set(settings) != GTK_PAGE_SET_ALL)
    return BAD_LAYOUT;
  if (gtk_printer_is_virtual(printer)) return file_destination(settings);
  if (!gtk_printer_accepts_pdf(printer)) return UNSUPPORTED;

  gtk_print_settings_set_paper_size(settings, gtk_page_setup_get_paper_size(page));
  gtk_print_settings_set(settings, "cups-print-scaling", "none");
  int fd = memfd_create("vapicore-label", MFD_CLOEXEC);
  if (fd < 0) return FAILED;
  int result = FAILED;
  if (receive_pdf(fd)) {
    g_autoptr(GtkPrintJob) job = gtk_print_job_new("VapiCore", printer, settings, page);
    if (job && gtk_print_job_set_source_fd(job, fd, NULL)) {
      result = -1;
      gtk_print_job_send(job, sent, &result, NULL);
      while (result < 0) g_main_context_iteration(NULL, TRUE);
    }
  }
  close(fd);
  return result;
}

int main(int argc, char **argv) {
  guint64 w, h, xid = 0;
  if ((argc != 3 && argc != 4) ||
      !g_ascii_string_to_unsigned(argv[1], 10, 25000, 210000, &w, NULL) ||
      !g_ascii_string_to_unsigned(argv[2], 10, 15000, 150000, &h, NULL) ||
      (argc == 4 && !g_ascii_string_to_unsigned(argv[3], 10, 0, G_MAXUINT32, &xid, NULL)) ||
      !gtk_init_check(NULL, NULL))
    return FAILED;
  double width = w / 1000.0, height = h / 1000.0;
  g_autofree char *name = g_strdup_printf("VapiCore · %.6g × %.6g mm", width, height);
  GtkWidget *dialog = gtk_print_unix_dialog_new(name, NULL);
  set_paper(GTK_PRINT_UNIX_DIALOG(dialog), width, height, name);
  attach_parent(dialog, xid);
  int response = gtk_dialog_run(GTK_DIALOG(dialog));
  gtk_widget_hide(dialog);
  int result = response == GTK_RESPONSE_OK ? submit(GTK_PRINT_UNIX_DIALOG(dialog), width, height) : CANCELLED;
  gtk_widget_destroy(dialog);
  return result;
}
