# HTTP API

The endpoints of the [NestJS](nestjs.md) and [Next.js](nextjs.md) packages accept the JSON of Google Vision's `images:annotate` method.

## Request

`POST` with `content-type: application/json`:

```json
{
  "requests": [
    {
      "image": { "content": "iVBORw0KGgo..." },
      "features": [{ "type": "DOCUMENT_TEXT_DETECTION" }],
      "imageContext": { "languageHints": ["en"] }
    }
  ]
}
```

| Field                        | Required | Notes                                                                            |
| ---------------------------- | -------- | -------------------------------------------------------------------------------- |
| `requests`                   | yes      | 1 to 16 images, unless configured differently                                    |
| `image.content`              | yes      | PNG, JPEG or WebP as base64                                                      |
| `features[].type`            | yes      | `TEXT_DETECTION` or `DOCUMENT_TEXT_DETECTION`                                    |
| `imageContext.languageHints` | no       | Must be [enabled on the server](languages-and-offline.md)                        |
| `imageContext.documents`     | no       | [Documents](documents.md) whose fields are returned: `aadhaar`, `pan`, `voterId` |

Other fields are ignored. `image.source` is refused, because fetching addresses chosen by callers would let them reach your internal network.

```bash
curl https://example.com/ocr \
  --header 'content-type: application/json' \
  --header 'authorization: Bearer YOUR_TOKEN' \
  --data "{\"requests\":[{\"image\":{\"content\":\"$(base64 < invoice.png | tr -d '\n')\"},\"features\":[{\"type\":\"DOCUMENT_TEXT_DETECTION\"}]}]}"
```

## Response

Status 200, with one response for each request and in the same order. See [the result](getting-started.md#3-understand-the-result) for the fields. With `documents`, each response also has [`document` and `documentAnnotations`](documents.md).

```json
{
  "responses": [
    { "textAnnotations": [], "fullTextAnnotation": null, "lineAnnotations": [] },
    {
      "textAnnotations": [],
      "fullTextAnnotation": null,
      "lineAnnotations": [],
      "error": { "code": 3, "message": "Unsupported image. Use PNG, JPEG or WebP." }
    }
  ]
}
```

**Check every response for an `error`.** The status is 200 even if single images failed. The code is a [`google.rpc.Code`](https://github.com/googleapis/googleapis/blob/master/google/rpc/code.proto): 3 for an invalid image, 4 for a timeout, 8 for a full queue.

## Errors

If the whole request fails, the status is not 200:

```json
{
  "error": {
    "code": 400,
    "message": "requests[0].features must be a list of 1 to 10 features.",
    "status": "INVALID_ARGUMENT"
  }
}
```

| Status | Meaning                                                      |
| ------ | ------------------------------------------------------------ |
| 400    | The request is not valid                                     |
| 401    | You need to sign in (sent by your own access check)          |
| 403    | You may not use this endpoint                                |
| 413    | The body is too large                                        |
| 415    | The content type is not JSON (Next.js)                       |
| 500    | Something unexpected happened. Details are in the server log |
