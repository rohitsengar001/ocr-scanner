import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readDocuments } from '../src/documents';
import { isAadhaarNumber } from '../src/documents/aadhaar';
import { createOcrClient, TesseractEngine, type DocumentType, type OcrClient } from '../src/index';
import { blankImage, box, bytesOf, fakeEngine } from './support/fixtures';

// All people and numbers are made up. The Aadhaar number is a test number of UIDAI.
type Line = string | [left: number, text: string][];

/** Places lines below each other, with letters of 10 x 20 pixels. */
function page(lines: readonly Line[], confidence = 0.95) {
  const toWords = (left: number, text: string, top: number) => {
    let x = left;
    return text.split(' ').map((word) => {
      const start = x;
      x += (word.length + 1) * 10;
      return { text: word, confidence, box: box(start, top, x - 10, top + 20) };
    });
  };
  return {
    blocks: [
      {
        paragraphs: [
          {
            lines: lines.map((line, index) => ({
              words: (typeof line === 'string' ? [[0, line] as const] : line).flatMap(
                ([left, text]) => toWords(left, text, index * 30),
              ),
            })),
          },
        ],
      },
    ],
  };
}
const ALL: DocumentType[] = ['aadhaar', 'pan', 'voterId'];
const read = (lines: readonly Line[], types = ALL) => readDocuments(page(lines), types)[0] ?? null;

describe('Aadhaar', () => {
  const FRONT = [
    'Government of India',
    'राहुल शर्मा',
    'Rahul Sharma',
    'जन्म तिथि/DOB: 15/08/1990',
    'पुरुष/ MALE',
    '9999 4105 7058',
    'VID : 9103 4567 2210 8844',
  ];

  it('reads the front', () => {
    expect(read(FRONT)).toMatchObject({
      type: 'aadhaar',
      isNumberValid: true,
      fields: {
        number: '999941057058',
        virtualId: '9103456722108844',
        name: 'Rahul Sharma',
        nameLocal: 'राहुल शर्मा',
        dateOfBirth: '1990-08-15',
        gender: 'MALE',
      },
    });
  });

  it('reads the English address next to the one in Hindi', () => {
    const back: Line[] = [
      'Unique Identification Authority of India',
      [
        [0, 'पता:'],
        [400, 'Address:'],
      ],
      [
        [0, 'मकान नं 42, गांधी नगर,'],
        [400, 'S/O Suresh Sharma, House No 42,'],
      ],
      [
        [0, 'राजस्थान - 302015'],
        [400, 'Jaipur, Rajasthan - 302015'],
      ],
      '9999 4105 7058',
    ];
    expect(read(back)?.fields).toEqual({
      number: '999941057058',
      address: 'S/O Suresh Sharma, House No 42, Jaipur, Rajasthan - 302015',
      pinCode: '302015',
    });
  });

  it('corrects the relation in front of an address', () => {
    const back = [
      'Unique Identification Authority of India',
      'Address:',
      ...['5/0 Suresh Sharma, House No 42,', 'Jaipur, Rajasthan - 302015', '9999 4105 7058'],
    ];
    expect(read(back)?.fields).toMatchObject({
      address: 'S/O Suresh Sharma, House No 42, Jaipur, Rajasthan - 302015',
    });
  });

  it('reports a misread number, and keeps a masked one', () => {
    const withNumber = (number: string) => read(FRONT.with(5, number), ['aadhaar']);
    expect(withNumber('9999 4105 7053')).toMatchObject({
      fields: { number: '999941057053' },
      isNumberValid: false,
    });
    const masked = withNumber('XXXX XXXX 7058');
    expect(masked?.fields).toMatchObject({ number: 'XXXXXXXX7058' });
    expect(masked).not.toHaveProperty('isNumberValid');
  });

  it('reads the year, and does not take the day of printing for the birthday', () => {
    const lines = ['Issue Date: 12/10/2014', ...FRONT.with(3, 'Year of Birth : 1978')];
    const { fields } = read(lines, ['aadhaar'])!;
    expect(fields).toMatchObject({ yearOfBirth: '1978', name: 'Rahul Sharma' });
    expect(fields).not.toHaveProperty('dateOfBirth');
  });

  it.each([
    ['groups with dashes', '9999-4105-7058'],
    ['letters that look like digits', '9999 41O5 7O58'],
    ['digits in Hindi', '९९९९ ४१०५ ७०५८'],
  ])('reads a number with %s', (_, number) => {
    expect(read(FRONT.with(5, number))?.fields).toMatchObject({ number: '999941057058' });
  });

  it('reads groups of digits that are far apart', () => {
    const groups: Line = [
      [0, '9999'],
      [120, '4105'],
      [240, '7058'],
    ];
    const lines = (FRONT as Line[]).with(5, groups);
    expect(read(lines)?.fields).toMatchObject({ number: '999941057058' });
  });

  it.each([
    'DOB : 5/8/1990',
    'DOB: O5/O8/199O',
    'Issue Date: 01/02/2015 DOB: 05/08/1990',
    '05/08/1990',
  ])('reads the date of birth from "%s"', (line) => {
    expect(read(FRONT.with(3, line))?.fields).toMatchObject({ dateOfBirth: '1990-08-05' });
  });

  it('leaves out a date in the future', () => {
    expect(read(FRONT.with(3, 'DOB: 15/08/2990'))?.fields).not.toHaveProperty('dateOfBirth');
  });

  it('accepts names that contain printed words', () => {
    for (const name of ['India Devi', 'Mary Card', "Maria D'Souza"]) {
      expect(read(FRONT.with(2, name))?.fields).toMatchObject({ name });
    }
    expect(read(FRONT.toSpliced(2, 1))?.fields).toMatchObject({ nameLocal: 'राहुल शर्मा' });
  });

  it('does not take other numbers of an address for the postal code', () => {
    const back = [
      'Unique Identification Authority of India',
      'Address: H.No. 400012/5, Sector 5,',
      'Pune, Maharashtra - 411 001',
      '9999 4105 7058',
    ];
    expect(read(back)?.fields).toMatchObject({
      address: 'H.No. 400012/5, Sector 5, Pune, Maharashtra - 411 001',
      pinCode: '411001',
    });
  });

  it('accepts a name with two letters below the same name in Hindi', () => {
    const short = FRONT.with(2, 'Om');
    expect(read(short.with(1, 'ओम'))?.fields).toMatchObject({ name: 'Om', nameLocal: 'ओम' });
    expect(read(short.with(1, '~ %'))?.fields).not.toHaveProperty('name');
  });

  it('writes Malayalam letters in the current way', () => {
    const local = 'നായര\u0d4d\u200d';
    expect(read(FRONT.with(1, local))?.fields).toMatchObject({ nameLocal: 'നായർ' });
  });

  it('does not take the head on the photo for a letter', () => {
    const result = page(FRONT);
    const line = result.blocks[0]!.paragraphs[0]!.lines[2]!;
    line.words.unshift({ text: 'O', confidence: 0.9, box: box(-80, 30, -20, 110) });
    const [document] = readDocuments(result, ALL);
    expect(document?.fields).toMatchObject({ name: 'Rahul Sharma' });
  });

  it('checks the last digit of the number', () => {
    expect(isAadhaarNumber('999941057058')).toBe(true);
    expect(isAadhaarNumber('999941057085')).toBe(false);
    expect(isAadhaarNumber('199941057058')).toBe(false);
  });
});

describe('PAN', () => {
  const fields = {
    number: 'ABCPE1234F',
    name: 'RAHUL SHARMA',
    fatherName: 'SURESH SHARMA',
    dateOfBirth: '1990-08-15',
  };
  const NEW = [
    'INCOME TAX DEPARTMENT GOVT. OF INDIA',
    'Permanent Account Number Card',
    'ABCPE1234F',
    'नाम / Name',
    'RAHUL SHARMA',
    "पिता का नाम / Father's Name",
    'SURESH SHARMA',
    'जन्म की तारीख / Date of Birth',
    '15/08/1990',
  ];

  it('reads cards with and without labels', () => {
    expect(read(NEW)).toMatchObject({ type: 'pan', fields, isNumberValid: true });
    const old = [
      'INCOME TAX DEPARTMENT GOVT. OF INDIA',
      ...['RAHUL SHARMA', 'SURESH SHARMA', '15/08/1990', 'Permanent Account Number', 'ABCPE1234F'],
    ];
    expect(read(old)).toMatchObject({ type: 'pan', fields });
  });

  it('corrects letters and digits that look alike', () => {
    expect(read(NEW.with(2, 'ABCPEI234F'))?.fields).toEqual(fields);
    expect(read(NEW.with(2, 'GOVERNMENT'))?.fields).not.toHaveProperty('number');
  });

  it('reads names of companies', () => {
    const company = NEW.with(2, 'ABCFE1234F').with(4, '3M CARD & SONS 24X7 LLP').toSpliced(5, 2);
    const { fields: found } = read(company.with(5, 'Date of Incorporation'))!;
    expect(found).toMatchObject({ name: '3M CARD & SONS 24X7 LLP', dateOfBirth: '1990-08-15' });
    expect(found).not.toHaveProperty('fatherName');
  });

  it('joins a long name, but never two names', () => {
    const long = NEW.toSpliced(4, 1, 'VENKATA SUBRAMANIAN', 'KRISHNAMURTHY');
    expect(read(long)?.fields).toMatchObject({
      name: 'VENKATA SUBRAMANIAN KRISHNAMURTHY',
      fatherName: 'SURESH SHARMA',
    });
    const withoutLabel = NEW.toSpliced(5, 1);
    expect(read(withoutLabel)?.fields).toMatchObject({ name: 'RAHUL SHARMA' });
  });

  it('leaves out an impossible date', () => {
    expect(read(NEW.with(8, '31/02/1990'))?.fields).not.toHaveProperty('dateOfBirth');
  });
});

describe('voter ID', () => {
  it('reads the short gender', () => {
    const lines = ['ELECTION COMMISSION OF INDIA', 'XYZ1234567', 'Sex : F'];
    expect(read(lines)?.fields).toEqual({ number: 'XYZ1234567', gender: 'FEMALE' });
  });

  it('reads names, the relation and the age', () => {
    const lines = [
      'ELECTION COMMISSION OF INDIA',
      'XYZ1234567',
      "Elector's Name : Sunita Devi",
      "Husband's Name : Ramesh Kumar",
      'Sex : Female',
      'Age as on 1.1.2008 : 25',
    ];
    expect(read(lines)).toMatchObject({
      type: 'voterId',
      isNumberValid: true,
      fields: {
        number: 'XYZ1234567',
        name: 'Sunita Devi',
        relativeName: 'Ramesh Kumar',
        relation: 'HUSBAND',
        gender: 'FEMALE',
        age: '25',
      },
    });
  });
});

it('does not take a bill with a PAN and a long number for a card', () => {
  const bill = ['Green Valley Stores', 'PAN: ABCPE1234F', 'Order 999941057058', 'Total 810.00'];
  expect(read(bill)).toBeNull();
});

it.each([
  ['a bill', ['Mobile 9876 5432 1012', 'Date 12/03/2024', 'Total 810.00']],
  ['an article', ['How to link your Aadhaar', 'The rules will change on 01/04/2024']],
  ['a letter', ['INCOME TAX DEPARTMENT', 'Dated 12/03/2024', 'Dear taxpayer']],
  [
    'a licence',
    ['GOVERNMENT OF INDIA', 'DRIVING LICENCE', 'Name : Rahul Sharma', 'DOB : 15/08/1990'],
  ],
])('does not take %s for a card', (_, lines) => {
  expect(read(lines)).toBeNull();
});

describe('images with several documents', () => {
  const AADHAAR = ['Government of India', 'Rahul Sharma', 'DOB: 15/08/1990', 'MALE'];
  const PAN = ['INCOME TAX DEPARTMENT', 'ABCPE1234F', 'Name', 'RAHUL SHARMA'];
  const BACK = ['Unique Identification Authority of India', 'Address: 42, Gandhi Nagar,'];
  const all = (lines: readonly Line[], types = ALL) =>
    readDocuments(page(lines), types).map(({ type, fields }) => ({ type, fields }));
  const number = '9999 4105 7058';

  it('reads each of them', () => {
    const found = all([...AADHAAR, number, ...PAN]);
    expect(found).toHaveLength(2);
    expect(found).toContainEqual({
      type: 'pan',
      fields: { number: 'ABCPE1234F', name: 'RAHUL SHARMA' },
    });
    expect(all([...AADHAAR, number, ...PAN], ['pan'])).toHaveLength(1);
  });

  it('reads cards next to each other', () => {
    const lines = [...AADHAAR, number].map((text, index): Line => [
      [0, text],
      [500, PAN[index] ?? ''],
    ]);
    expect(
      all(lines)
        .map(({ type }) => type)
        .sort(),
    ).toEqual(['aadhaar', 'pan']);
  });

  it('tells two people apart, and puts the front and the back together', () => {
    const other = ['Government of India', 'Amit Das', 'DOB: 19/07/1969', 'MALE', '3000 1000 2005'];
    expect(all([...AADHAAR, number, ...other])).toHaveLength(2);
    const back = [...BACK, 'Jaipur - 302015', number];
    const together = all([...AADHAAR, number, ...PAN, ...back]);
    expect(together).toHaveLength(2);
    expect(together.find(({ type }) => type === 'aadhaar')?.fields).toMatchObject({
      name: 'Rahul Sharma',
      pinCode: '302015',
    });
  });

  it('keeps the fields of a form together', () => {
    const form = ['LOAN', 'Name : Rahul Sharma', 'Aadhaar No : 9999 4105 7058', 'PAN : ABCPE1234F'];
    expect(all([...form, 'DOB : 15/08/1990', 'Gender : Male'])).toHaveLength(1);
  });
});

describe('the `documents` option', () => {
  const engine = () => fakeEngine(async () => page(['INCOME TAX DEPARTMENT', 'ABCPE1234F']));

  it('adds a document only if it was asked for', async () => {
    const image = await bytesOf(blankImage().png());
    const plain = createOcrClient({ engine: engine() });
    expect(await plain.textDetection(image)).not.toHaveProperty('document');

    const client = createOcrClient({ engine: engine(), documents: ['pan'] });
    expect((await client.textDetection(image)).document).toMatchObject({
      type: 'pan',
      fields: { number: 'ABCPE1234F' },
    });
    const other = await client.textDetection(image, { documents: ['aadhaar'] });
    expect(other.document).toBeNull();
    expect(other.documentAnnotations).toEqual([]);
  });

  it('refuses unknown documents', () => {
    const documents = ['passport'] as unknown as DocumentType[];
    expect(() => createOcrClient({ documents })).toThrow('aadhaar, pan, voterId');
  });
});

describe('images of cards', () => {
  let cachePath: string;
  let client: OcrClient;
  beforeAll(async () => {
    cachePath = await mkdtemp(join(tmpdir(), 'ocr-scanner-test-'));
    const assets = new TesseractEngine({ allowDownload: false, cachePath });
    client = createOcrClient({ documents: ALL, languages: ['hi', 'en'], engine: assets });
  });
  afterAll(async () => {
    await client.close();
    await rm(cachePath, { recursive: true, force: true });
  });
  const fixture = (name: string) =>
    readFile(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

  it('reads a photographed Aadhaar card', async () => {
    const { document } = await client.documentTextDetection(await fixture('aadhaar-photo.jpg'));
    expect(document).toMatchObject({
      type: 'aadhaar',
      fields: { number: '999941057058', name: 'Rahul Sharma', dateOfBirth: '1990-08-15' },
    });
  });

  it('reads a small card with a QR code on a striped table', async () => {
    const { document } = await client.documentTextDetection(await fixture('aadhaar-table.jpg'));
    expect(document?.fields).toEqual({
      number: '999941057058',
      virtualId: '9103456722108844',
      name: 'Sanjay Chaudhary',
      nameLocal: 'संजय चौधरी',
      dateOfBirth: '1974-07-01',
      gender: 'MALE',
    });
  });

  it('finds the script of the name among many', async () => {
    // Labels in two languages must not lead to the wrong script.
    const assets = new TesseractEngine({ allowDownload: false, cachePath });
    const many = createOcrClient({
      documents: ['aadhaar'],
      languages: ['en', 'ko', 'ar', 'hi'],
      engine: assets,
    });
    const { document } = await many.documentTextDetection(await fixture('aadhaar-photo.jpg'));
    await many.close();
    expect(document?.fields).toMatchObject({ name: 'Rahul Sharma', nameLocal: 'राहुल शर्मा' });
  });

  it('does not take an upright card for a turned one', async () => {
    // Without chosen languages, a turned page is considered before the rarer scripts.
    const assets = new TesseractEngine({ allowDownload: false, cachePath });
    const automatic = createOcrClient({ documents: ['aadhaar'], engine: assets });
    const { document } = await automatic.documentTextDetection(await fixture('aadhaar-tilted.jpg'));
    await automatic.close();
    expect(document?.fields).toMatchObject({ name: 'Rahul Sharma', nameLocal: 'राहुल शर्मा' });
  });

  it('finds the fields on a card that was scanned sideways', async () => {
    const turned = await sharp(await fixture('aadhaar-photo.jpg'))
      .rotate(90)
      .jpeg()
      .toBuffer();
    const { document } = await client.documentTextDetection(turned);
    expect(document?.fields).toMatchObject({ number: '999941057058', name: 'Rahul Sharma' });
  });

  it('reads a PAN card', async () => {
    const { document } = await client.documentTextDetection(await fixture('pan.png'));
    expect(document?.fields).toEqual({
      number: 'ABCPE1234F',
      name: 'RAHUL SHARMA',
      fatherName: 'SURESH KUMAR SHARMA',
      dateOfBirth: '1990-08-15',
    });
  });
});
