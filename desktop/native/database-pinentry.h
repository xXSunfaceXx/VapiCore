#ifndef VAPICORE_DATABASE_PINENTRY_H
#define VAPICORE_DATABASE_PINENTRY_H
#include <stddef.h>
typedef struct {
  const char *language, *title, *enroll, *unlock, *prompt, *accept, *cancel, *retries;
} vp_pin_text;
enum { VP_PIN_OK, VP_PIN_CANCEL, VP_PIN_TIMEOUT, VP_PIN_INVALID, VP_PIN_UNAVAILABLE };
int vp_pinentry_find(const char *helper, char *out, size_t capacity);
int vp_pinentry_request(const char *executable, const vp_pin_text *text, int enrollment,
                        int retries, char *pin, size_t capacity);
#endif
