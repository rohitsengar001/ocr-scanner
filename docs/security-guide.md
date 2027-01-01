# Security guide

To report a vulnerability, see the [security policy](../SECURITY.md).

## What is built in

| Risk                                                          | Protection                                                                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Callers make your server fetch addresses (SSRF) or read files | Only image data is accepted. Paths and web addresses are refused                                                              |
| Disguised files                                               | The type is read from the content, and only PNG, JPEG and WebP reach a decoder                                                |
| Images that explode in memory                                 | File size and pixel count are checked before anything is decoded                                                              |
| Overload                                                      | Limited workers, queue, batch size and processing time                                                                        |
| Work for callers who have left                                | Recognition stops when the caller disconnects                                                                                 |
| Open endpoints by accident                                    | `guards` and `authorize` are required                                                                                         |
| Other websites using a visitor's cookies (CSRF)               | The Next.js route accepts JSON only, which browsers do not send to other sites without permission                             |
| Leaking internal details                                      | Callers see general messages. Details go to your log                                                                          |
| Loading unexpected language files                             | Only configured languages and English are used, or a fixed list with `'auto'`, and their names cannot contain path characters |
| Manipulated language models                                   | Installed packages are covered by your lockfile. Checksums are optional                                                       |
| Crashes caused by damaged images                              | Recognition runs in a separate thread that is replaced after an error                                                         |

Images and results are never stored, logged or sent anywhere by the packages.

## Your checklist

- [ ] Protect the endpoint with a real access check.
- [ ] Add a rate limit per user. The queue protects the server, but one user can still fill it.
- [ ] Lower `limits` to what your app needs.
- [ ] Install the language packages and set `allowDownload: false`.
- [ ] In browsers, [host the engine files yourself](languages-and-offline.md#browsers).
- [ ] Keep `sharp` up to date. It decodes untrusted images, and its libraries receive security fixes regularly.
- [ ] **Treat recognised text as untrusted input.** An image can contain HTML, SQL or instructions for an AI model. Escape it, use query parameters, and never run it.
- [ ] Do not decide about money or identity on the basis of recognised text alone.
- [ ] Scanned documents often contain personal data. Delete images you no longer need, and keep results out of your logs.

## Content Security Policy

If the engine files are on your own server, this policy is enough for recognition in the browser:

```
script-src 'self' 'wasm-unsafe-eval' blob:;
worker-src blob:;
connect-src 'self' data:;
```

With the default CDN, also add `https://cdn.jsdelivr.net` to `script-src` and `connect-src`.

## How releases are protected

- Releases are built by GitHub Actions and published without a long-lived npm token. npm shows the provenance of each version.
- Actions are pinned to exact commits, and dependencies are updated only after a waiting period.
- Every change is checked by CodeQL, a dependency review and `npm audit`.

Check a release yourself with `npm audit signatures`.
