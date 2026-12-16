/* Local CTAP2 helper. No network, PINs or secrets in arguments/logs.
 * stdin: operation, language, credential (hex), public key (hex), salt (hex).
 * PIN is requested after device validation, directly through native Pinentry.
 * FIDO2 PIN/user verification is always required to keep hmac-secret on one branch.
 */
#include "database-pinentry.h"
#include "database-pin-texts.h"
#if (defined(VP_TARGET_X64) && !defined(__x86_64__)) || (defined(VP_TARGET_ARM64) && !defined(__aarch64__))
#error FIDO2 helper architecture does not match the application
#endif
#include <fido.h>
#include <fido/es256.h>
#include <openssl/rand.h>
#include <openssl/crypto.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef _WIN32
#include <sys/resource.h>
#include <signal.h>
#else
#include "database-fido-windows.h"
#endif

static const char *rp = "vapicore.local";
static int fail(const char *code) { printf("{\"error\":\"%s\"}\n", code); return 1; }
static int device_error(int code) {
  if (code == FIDO_ERR_KEEPALIVE_CANCEL) return fail("DB_FACTOR_CANCELLED");
  if (code == FIDO_ERR_PIN_BLOCKED) return fail("DB_FACTOR_PIN_BLOCKED");
  if (code == FIDO_ERR_PIN_AUTH_BLOCKED) return fail("DB_FACTOR_PIN_AUTH_BLOCKED");
  if (code == FIDO_ERR_PIN_INVALID || code == FIDO_ERR_PIN_AUTH_INVALID || code == FIDO_ERR_PIN_REQUIRED)
    return fail("DB_FACTOR_PIN");
  if (code == FIDO_ERR_ACTION_TIMEOUT || code == FIDO_ERR_USER_ACTION_TIMEOUT)
    return fail("DB_FACTOR_TIMEOUT");
  return fail("DB_FACTOR_DEVICE");
}
static int line(char *out, size_t capacity) {
  if (!fgets(out, (int)capacity, stdin)) return 0;
  size_t n = strlen(out);
  if (n == 0 || out[n-1] != '\n') return 0;
  out[n-1] = 0;
  return 1;
}
static int nibble(char c) {
  if (c >= '0' && c <= '9') return c-'0';
  if (c >= 'a' && c <= 'f') return c-'a'+10;
  return -1;
}
static size_t decode(const char *s, unsigned char *out, size_t maximum) {
  size_t n = strlen(s);
  if (n % 2 || n / 2 > maximum) return 0;
  for (size_t i=0; i<n/2; i++) {
    int a=nibble(s[i*2]), b=nibble(s[i*2+1]);
    if (a<0 || b<0) return 0;
    out[i]=(unsigned char)((a<<4)|b);
  }
  return n/2;
}
static void hex(const unsigned char *p, size_t n) { for (size_t i=0; i<n; i++) printf("%02x", p[i]); }
static int set_assertion_challenge(fido_assert_t *a, fido_dev_t *dev, const unsigned char challenge[32]) {
#ifdef _WIN32
  if (fido_dev_is_winhello(dev)) {
    char json[192];
    size_t len = windows_client_data(json, sizeof(json), "get", challenge);
    return len && fido_assert_set_clientdata(a, (unsigned char *)json, len) == FIDO_OK;
  }
#else
  (void)dev;
#endif
  return fido_assert_set_clientdata_hash(a, challenge, 32) == FIDO_OK;
}
static int assertion(fido_dev_t *dev, const char *pin, const unsigned char *id, size_t id_len,
                     const unsigned char *pub, const unsigned char *salt, unsigned char *secret) {
  unsigned char challenge[32];
  fido_assert_t *a=fido_assert_new();
  es256_pk_t *pk=es256_pk_new();
  int result=FIDO_ERR_INTERNAL;
  if (!a || !pk || RAND_bytes(challenge, sizeof(challenge)) != 1) goto done;
  if (!set_assertion_challenge(a, dev, challenge)) goto done;
  if (es256_pk_from_ptr(pk, pub, 64) != FIDO_OK ||
      fido_assert_set_rp(a, rp) != FIDO_OK ||
      fido_assert_allow_cred(a, id, id_len) != FIDO_OK ||
      fido_assert_set_extensions(a, FIDO_EXT_HMAC_SECRET) != FIDO_OK ||
      fido_assert_set_hmac_salt(a, salt, 32) != FIDO_OK ||
      fido_assert_set_up(a, FIDO_OPT_TRUE) != FIDO_OK ||
      fido_assert_set_uv(a, FIDO_OPT_TRUE) != FIDO_OK) goto done;
  result=fido_dev_get_assert(dev, a, pin);
#ifdef _WIN32
  if (fido_dev_is_winhello(dev) && result == FIDO_ERR_OPERATION_DENIED)
    result = FIDO_ERR_KEEPALIVE_CANCEL;
#endif
  if (result != FIDO_OK) goto done;
  /* CTAP permits an omitted credential ID for our single-entry allow list.
   * The stored public key and fresh challenge still bind the assertion. */
  if (fido_assert_count(a) != 1 ||
      (fido_assert_id_len(a, 0) != 0 &&
       (fido_assert_id_len(a, 0) != id_len || CRYPTO_memcmp(fido_assert_id_ptr(a, 0), id, id_len))) ||
      fido_assert_hmac_secret_len(a, 0) != 32 ||
      fido_assert_verify(a, 0, COSE_ES256, pk) != FIDO_OK) { result=FIDO_ERR_INVALID_SIG; goto done; }
  memcpy(secret, fido_assert_hmac_secret_ptr(a, 0), 32);
done:
  fido_assert_free(&a); es256_pk_free(&pk); OPENSSL_cleanse(challenge, sizeof(challenge));
  return result;
}
int main(int argc, char **argv) {
#ifndef _WIN32
  struct rlimit limit={0,0}; (void)setrlimit(RLIMIT_CORE, &limit);
  (void)signal(SIGPIPE,SIG_IGN);
#endif
  if (argc == 2 && strcmp(argv[1], "--probe") == 0) { puts("{\"version\":2}"); return 0; }
  if (argc != 1) return fail("DB_FACTOR_INVALID");
  char op[16], language[8], input[2050], pin[64]={0}, pinentry[4096];
  const vp_pin_text *text=NULL;
  unsigned char id[1024], pub[64], salt[32], secret[32]={0};
  size_t id_len=0;
  int rc=1, status=FIDO_ERR_INTERNAL;
  if (!line(op,sizeof(op)) || (strcmp(op,"create") && strcmp(op,"unlock")) || !line(language,sizeof(language)))
    return fail("DB_FACTOR_INVALID");
  for (size_t i=0;i<sizeof(vp_pin_texts)/sizeof(vp_pin_texts[0]);i++)
    if (!strcmp(language,vp_pin_texts[i].language)) text=&vp_pin_texts[i];
  if (!text) return fail("DB_FACTOR_INVALID");
  if (!strcmp(op,"unlock")) {
    if (!line(input,sizeof(input)) || !(id_len=decode(input,id,sizeof(id))) ||
        !line(input,sizeof(input)) || decode(input,pub,sizeof(pub)) != 64 ||
        !line(input,sizeof(input)) || decode(input,salt,sizeof(salt)) != 32) {
      OPENSSL_cleanse(pin,sizeof(pin)); return fail("DB_FACTOR_INVALID");
    }
  }
#ifdef _WIN32
  vp_webauthn api = {0};
  int broker_available = load_webauthn(&api);
#endif
  fido_init(0);
  fido_dev_info_t *list=fido_dev_info_new(64);
  fido_dev_t *dev=NULL;
  fido_cred_t *cred=NULL;
  size_t count=0, supported=0;
  if (!list || fido_dev_info_manifest(list,64,&count) != FIDO_OK) { rc=fail("DB_FACTOR_DEVICE"); goto done; }
  for (size_t i=0;i<count;i++) {
    const fido_dev_info_t *info=fido_dev_info_ptr(list,i);
    fido_dev_t *candidate=fido_dev_new();
    if (!candidate) continue;
    fido_dev_set_timeout(candidate,5000);
    if (fido_dev_open(candidate,fido_dev_info_path(info)) != FIDO_OK) { fido_dev_free(&candidate); continue; }
    fido_cbor_info_t *cbor=fido_cbor_info_new();
    int usable=0;
    if (cbor && fido_dev_is_fido2(candidate) && !fido_dev_is_winhello(candidate) &&
        fido_dev_get_cbor_info(candidate,cbor) == FIDO_OK) {
      char **ext=fido_cbor_info_extensions_ptr(cbor);
      for (size_t j=0;j<fido_cbor_info_extensions_len(cbor);j++) if (!strcmp(ext[j],"hmac-secret")) usable=1;
    }
    fido_cbor_info_free(&cbor);
    if (usable) { supported++; if (!dev) { dev=candidate; continue; } }
    fido_dev_close(candidate); fido_dev_free(&candidate);
  }
  int use_broker = 0;
#ifdef _WIN32
  use_broker = !supported && broker_available;
  if (use_broker) {
    dev = fido_dev_new();
    if (!dev || fido_dev_open(dev, "windows://hello") != FIDO_OK || !fido_dev_is_winhello(dev)) {
      rc = fail("DB_FACTOR_UNSUPPORTED");
      goto done;
    }
  }
#endif
  if (!use_broker) {
    if (supported != 1) { rc=fail(supported ? "DB_FACTOR_MULTIPLE_DEVICES" : "DB_FACTOR_DEVICE"); goto done; }
    if (!fido_dev_has_pin(dev)) { rc=fail("DB_FACTOR_PIN_NOT_SET"); goto done; }
    int retries=0;
    status=fido_dev_get_retry_count(dev,&retries);
    if (status!=FIDO_OK) { rc=device_error(status);goto done; }
    if (retries<=0) { rc=fail("DB_FACTOR_PIN_BLOCKED");goto done; }
    if (!vp_pinentry_find(argv[0],pinentry,sizeof(pinentry))) { rc=fail("DB_FACTOR_PIN_DIALOG");goto done; }
    int prompted=vp_pinentry_request(pinentry,text,!strcmp(op,"create"),retries,pin,sizeof(pin));
    if (prompted!=VP_PIN_OK) {
      switch (prompted) {
        case VP_PIN_CANCEL: rc = fail("DB_FACTOR_CANCELLED"); break;
        case VP_PIN_TIMEOUT: rc = fail("DB_FACTOR_TIMEOUT"); break;
        case VP_PIN_INVALID: rc = fail("DB_FACTOR_PIN_INPUT"); break;
        default: rc = fail("DB_FACTOR_PIN_DIALOG"); break;
      }
      goto done;
    }
  }
  fido_dev_set_timeout(dev,45000);
  if (!strcmp(op,"create")) {
    unsigned char user[32], challenge[32];
    cred=fido_cred_new();
    if (!cred || RAND_bytes(user,32) != 1 || RAND_bytes(challenge,32) != 1 || RAND_bytes(salt,32) != 1 ||
        fido_cred_set_type(cred,COSE_ES256) != FIDO_OK ||
        fido_cred_set_rp(cred,rp,"VapiCore database") != FIDO_OK ||
        fido_cred_set_user(cred,user,32,"database","VapiCore database",NULL) != FIDO_OK ||
        fido_cred_set_extensions(cred,FIDO_EXT_HMAC_SECRET) != FIDO_OK ||
        fido_cred_set_rk(cred,FIDO_OPT_FALSE) != FIDO_OK ||
        fido_cred_set_uv(cred,FIDO_OPT_TRUE) != FIDO_OK) { rc=fail("DB_FACTOR_FAILED"); goto done; }
#ifdef _WIN32
    if (use_broker) status=windows_make_credential(&api,cred,user,challenge);
#endif
    if (!use_broker) {
      status=fido_cred_set_clientdata_hash(cred,challenge,sizeof(challenge));
      if (status == FIDO_OK) status=fido_dev_make_cred(dev,cred,pin);
    }
    if (status != FIDO_OK) { rc=device_error(status); goto done; }
    status=fido_cred_x5c_len(cred) ? fido_cred_verify(cred) : fido_cred_verify_self(cred);
    id_len=fido_cred_id_len(cred);
    if (status != FIDO_OK || id_len<16 || id_len>sizeof(id) || fido_cred_pubkey_len(cred)!=64) {
      rc=fail("DB_FACTOR_INVALID"); goto done;
    }
    memcpy(id,fido_cred_id_ptr(cred),id_len); memcpy(pub,fido_cred_pubkey_ptr(cred),64);
  }
  status=assertion(dev,pin[0] ? pin : NULL,id,id_len,pub,salt,secret);
  if (status != FIDO_OK) { rc=device_error(status); goto done; }
  printf("{\"credential\":\""); hex(id,id_len); printf("\",\"publicKey\":\""); hex(pub,64);
  printf("\",\"salt\":\""); hex(salt,32); printf("\",\"secret\":\""); hex(secret,32); puts("\"}");
  rc=0;
done:
  OPENSSL_cleanse(pin,sizeof(pin)); OPENSSL_cleanse(input,sizeof(input));
  OPENSSL_cleanse(secret,sizeof(secret));
  fido_cred_free(&cred); if (dev) fido_dev_close(dev); fido_dev_free(&dev); fido_dev_info_free(&list,64);
  return rc;
}
