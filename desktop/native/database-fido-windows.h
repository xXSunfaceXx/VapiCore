#ifndef VAPICORE_DATABASE_FIDO_WINDOWS_H
#define VAPICORE_DATABASE_FIDO_WINDOWS_H

#include <windows.h>
#include <webauthn.h>

/* libfido2 can evaluate the raw CTAP hmac-secret salt through Windows WebAuthn.
 * MakeCredential also needs to restrict registration to an external authenticator,
 * which libfido2's windows://hello registration API cannot request. */
typedef __typeof__(WebAuthNAuthenticatorMakeCredential) vp_make_fn;
typedef __typeof__(WebAuthNFreeCredentialAttestation) vp_release_fn;
typedef __typeof__(WebAuthNGetApiVersionNumber) vp_version_fn;
typedef struct {
  vp_make_fn *make;
  vp_release_fn *release;
  vp_version_fn *version;
} vp_webauthn;

static int load_webauthn(vp_webauthn *api) {
  HMODULE dll = LoadLibraryExW(L"webauthn.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
  if (!dll) return 0;
  FARPROC make = GetProcAddress(dll, "WebAuthNAuthenticatorMakeCredential");
  FARPROC release = GetProcAddress(dll, "WebAuthNFreeCredentialAttestation");
  FARPROC version = GetProcAddress(dll, "WebAuthNGetApiVersionNumber");
  _Static_assert(sizeof(api->make) == sizeof(make) && sizeof(api->release) == sizeof(release) &&
                 sizeof(api->version) == sizeof(version), "WebAuthn pointer size mismatch");
  memcpy(&api->make, &make, sizeof(make));
  memcpy(&api->release, &release, sizeof(release));
  memcpy(&api->version, &version, sizeof(version));
  /* API v4 added get-assertion options v6 and the raw hmac-secret result. */
  return api->make && api->release && api->version && api->version() >= 4;
}

static size_t windows_client_data(char *json, size_t capacity, const char *type,
                                  const unsigned char challenge[32]) {
  const char alphabet[] = "0123456789abcdef";
  char token[65];
  for (size_t i = 0; i < 32; i++) {
    token[i * 2] = alphabet[challenge[i] >> 4];
    token[i * 2 + 1] = alphabet[challenge[i] & 15];
  }
  token[64] = '\0';
  int len = snprintf(json, capacity,
    "{\"type\":\"webauthn.%s\",\"challenge\":\"%s\",\"origin\":\"https://vapicore.local\"}",
    type, token);
  return len > 0 && (size_t)len < capacity ? (size_t)len : 0;
}

static int windows_make_credential(const vp_webauthn *api, fido_cred_t *cred,
                                   unsigned char user_id[32], const unsigned char challenge[32]) {
  char json[192];
  size_t len = windows_client_data(json, sizeof(json), "create", challenge);
  if (!len || fido_cred_set_clientdata(cred, (unsigned char *)json, len) != FIDO_OK)
    return FIDO_ERR_INTERNAL;
  WEBAUTHN_CLIENT_DATA data = {1, (DWORD)len, (BYTE *)json, L"SHA-256"};
  WEBAUTHN_RP_ENTITY_INFORMATION rp_info = {1, L"vapicore.local", L"VapiCore", NULL};
  WEBAUTHN_USER_ENTITY_INFORMATION user = {1, 32, user_id, L"database", NULL, L"VapiCore database"};
  WEBAUTHN_COSE_CREDENTIAL_PARAMETER alg = {1, L"public-key", COSE_ES256};
  WEBAUTHN_COSE_CREDENTIAL_PARAMETERS params = {1, &alg};
  BOOL enabled = TRUE;
  WEBAUTHN_EXTENSION extension = {L"hmac-secret", sizeof(enabled), &enabled};
  WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS options = {0};
  options.dwVersion = 1;
  options.dwTimeoutMilliseconds = 60000;
  options.Extensions.cExtensions = 1;
  options.Extensions.pExtensions = &extension;
  options.dwAuthenticatorAttachment = WEBAUTHN_AUTHENTICATOR_ATTACHMENT_CROSS_PLATFORM;
  options.dwUserVerificationRequirement = WEBAUTHN_USER_VERIFICATION_REQUIREMENT_REQUIRED;
  options.dwAttestationConveyancePreference = WEBAUTHN_ATTESTATION_CONVEYANCE_PREFERENCE_DIRECT;
  /* Windows only enables hmac-secret for discoverable credentials. */
  options.bRequireResidentKey = TRUE;
  PWEBAUTHN_CREDENTIAL_ATTESTATION att = NULL;
  HRESULT hr = api->make(GetForegroundWindow(), &rp_info, &user, &params, &data, &options, &att);
  int result = FIDO_ERR_INTERNAL;
  if (SUCCEEDED(hr) && att && att->dwVersion >= WEBAUTHN_CREDENTIAL_ATTESTATION_VERSION_3 &&
      (att->dwUsedTransport == WEBAUTHN_CTAP_TRANSPORT_USB ||
       att->dwUsedTransport == WEBAUTHN_CTAP_TRANSPORT_NFC ||
       att->dwUsedTransport == WEBAUTHN_CTAP_TRANSPORT_BLE) &&
      att->pbAttestationObject && att->cbAttestationObject <= 65536)
    result = fido_cred_set_attobj(cred, att->pbAttestationObject, att->cbAttestationObject);
  else if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED) || hr == NTE_USER_CANCELLED)
    result = FIDO_ERR_KEEPALIVE_CANCEL;
  else if (hr == HRESULT_FROM_WIN32(ERROR_TIMEOUT))
    result = FIDO_ERR_ACTION_TIMEOUT;
  if (att) api->release(att);
  return result;
}
#endif
