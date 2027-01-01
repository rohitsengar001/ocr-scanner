# Documents: Aadhaar, PAN and voter ID

Name the documents you expect, and get their fields as keys and values. There is no need to search the text yourself.

```ts
import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';

const client = createOcrClient({
  languages: ['en', 'hi'],
  documents: ['aadhaar', 'pan'],
});

const { document } = await client.documentTextDetection(image);

if (document?.type === 'pan') {
  console.log(document.fields.number, document.fields.name);
}
```

The result contains everything as before. In addition, `document` holds the card, and `documentAnnotations` is a list for [images with several cards](#several-cards-and-both-sides):

```json
{
  "fullTextAnnotation": { "text": "INCOME TAX DEPARTMENT …" },
  "document": {
    "type": "pan",
    "fields": {
      "number": "ABCPE1234F",
      "name": "RAHUL SHARMA",
      "fatherName": "SURESH KUMAR SHARMA",
      "dateOfBirth": "1990-08-15"
    },
    "confidence": { "number": 0.96, "name": 0.96, "fatherName": 0.95, "dateOfBirth": 0.96 },
    "isNumberValid": true
  }
}
```

| `document` is | Meaning                                         |
| ------------- | ----------------------------------------------- |
| an object     | One of the documents was recognised             |
| `null`        | The image shows none of the documents you named |
| missing       | You did not name any documents                  |

## Choose the documents

Set `documents` on the client to use them for every scan. A single scan can name others, or none:

```ts
await client.documentTextDetection(image, { documents: ['voterId'] });
await client.documentTextDetection(invoice, { documents: [] }); // text only
```

If you name several, each card is matched with the one that fits best. Name only those you accept.

| Package      | For every scan                                  | For one scan                                             |
| ------------ | ----------------------------------------------- | -------------------------------------------------------- |
| Core, NestJS | `documents` in the client or module options     | `documents` in the options of a call                     |
| Next.js      | `documents` in `getOcrClient`                   | `useOcr({ documents: ['pan'] })`                         |
| Angular      | `provideOcr({ local: { documents: ['pan'] } })` | `<input type="file" ocrFileInput [documents]="['pan']">` |
| HTTP         | `documents` of the client on the server         | `"imageContext": { "documents": ["pan"] }`               |

## Fields

Only fields that were found are present, so check each one before you use it. All values are strings.

### `aadhaar`

| Field         | Example                                   | Notes                                  |
| ------------- | ----------------------------------------- | -------------------------------------- |
| `number`      | `999941057058`                            | `XXXXXXXX7058` on masked cards         |
| `virtualId`   | `9103456722108844`                        |                                        |
| `name`        | `Rahul Sharma`                            |                                        |
| `nameLocal`   | `राहुल शर्मा`                               | Enable the language of the card for it |
| `dateOfBirth` | `1990-08-15`                              |                                        |
| `yearOfBirth` | `1978`                                    | On cards that show only the year       |
| `gender`      | `MALE`, `FEMALE` or `OTHER`               |                                        |
| `address`     | `House No 42, Jaipur, Rajasthan - 302015` | In English, from the back of the card  |
| `pinCode`     | `302015`                                  | From the address                       |

### `pan`

| Field         | Example         | Notes                                       |
| ------------- | --------------- | ------------------------------------------- |
| `number`      | `ABCPE1234F`    |                                             |
| `name`        | `RAHUL SHARMA`  |                                             |
| `fatherName`  | `SURESH SHARMA` | Missing on cards of companies               |
| `dateOfBirth` | `1990-08-15`    | Date of incorporation on cards of companies |

### `voterId`

| Field                | Example                                  | Notes                                |
| -------------------- | ---------------------------------------- | ------------------------------------ |
| `number`             | `ABC1234567`                             | Or the older form `RJ/12/345/678901` |
| `name`               | `Sunita Devi`                            |                                      |
| `relativeName`       | `Ramesh Kumar`                           |                                      |
| `relation`           | `FATHER`, `MOTHER`, `HUSBAND` or `OTHER` | How the relative is related          |
| `dateOfBirth`        | `1978-04-21`                             |                                      |
| `age`                | `25`                                     | If there is no date of birth         |
| `gender`             | `FEMALE`                                 |                                      |
| `address`, `pinCode` |                                          | From the back of the card            |

### Several cards and both sides

One image may show the front and the back of a card. If one image shows several cards, such as a photocopy of an Aadhaar card and a PAN card, `documentAnnotations` lists all of them, and `document` is the clearest one:

```ts
const { documentAnnotations = [] } = await client.documentTextDetection(image);
const pan = documentAnnotations.find(({ type }) => type === 'pan');
```

If the sides are separate images:

```ts
const sides = await Promise.all([front, back].map((side) => client.documentTextDetection(side)));
const fields = Object.assign({}, ...sides.map(({ document }) => document?.fields));
```

## Check the result

`isNumberValid` tells whether the number has the right form. For Aadhaar, the check digit is verified as well. `false` means that a digit was misread, so ask for a better photo. A `virtualId` has a check digit, too, and is left out if it does not match.

**It does not prove that a card is real, or that it belongs to the person who sent it.** Only the official services of the issuer can do that.

Let the user confirm the fields, above all those with a low `confidence`. In a test with 54 generated photos of cards, with QR codes, patterns, reflections, shadows and poor light, about 97% of the 288 fields were correct, and all card numbers were. Most of the others were missing, and a few had a wrong letter. Real cards may be harder, so test with them before you rely on it.

## Better results

- Fields that cannot be read are left out. If a field you need is missing, ask for a better photo.
- Name the languages of the cards, such as `['en', 'hi']`. That is faster, and needed for a reliable `nameLocal`.
- Show the whole card, and avoid reflections on the text. [Image clean-up](image-quality.md) cuts it out and straightens it.
- Go close enough. The card should be at least 700 pixels wide, and more for the virtual ID, which is printed very small.

## Personal data

These cards contain sensitive data, and laws restrict how Aadhaar numbers may be collected and stored. Ask a lawyer if you are not sure what applies to you.

- Scan only what you need, and with the consent of the holder.
- The package stores and logs nothing. Keep the results out of your own logs, too, and delete the images.
- Show and store only the last four digits of an Aadhaar number if that is enough: `number.slice(-4)`. The full number is also in `fullTextAnnotation`, `textAnnotations` and `lineAnnotations`.
- Recognition in the browser keeps the image on the device.
