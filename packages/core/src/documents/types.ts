/** Documents whose fields can be read by name. */
export const DOCUMENT_TYPES = ['aadhaar', 'pan', 'voterId'] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type Gender = 'MALE' | 'FEMALE' | 'OTHER';

/** Fields of an Aadhaar card. The address and the PIN code are on the back. */
export interface AadhaarFields {
  /** 12 digits without spaces. Hidden digits of a masked card are `X`. */
  number?: string;
  /** The 16 digits of the virtual ID. */
  virtualId?: string;
  name?: string;
  /** The name in the other script of the card, such as Hindi. */
  nameLocal?: string;
  /** As `YYYY-MM-DD`. */
  dateOfBirth?: string;
  /** Set on cards that show only the year. */
  yearOfBirth?: string;
  gender?: Gender;
  address?: string;
  pinCode?: string;
}

/** Fields of a PAN card. */
export interface PanFields {
  number?: string;
  name?: string;
  fatherName?: string;
  /** As `YYYY-MM-DD`. For companies, the date on which they were founded. */
  dateOfBirth?: string;
}

/** Fields of a voter ID (EPIC). */
export interface VoterIdFields {
  number?: string;
  name?: string;
  /** Name of the father, mother, husband or other relative. */
  relativeName?: string;
  relation?: 'FATHER' | 'MOTHER' | 'HUSBAND' | 'OTHER';
  /** As `YYYY-MM-DD`. */
  dateOfBirth?: string;
  /** Age on the day that the card mentions, if it shows no date of birth. */
  age?: string;
  gender?: Gender;
  address?: string;
  pinCode?: string;
}

interface DocumentResult<Type extends DocumentType, Fields> {
  type: Type;
  /** Only fields that were found. */
  fields: Fields;
  /** How sure the engine is about the text of each field, from 0 to 1. */
  confidence: { [Name in keyof Fields]?: number };
  /**
   * Whether the number has the right form, and for Aadhaar the right check
   * digit. This finds reading mistakes. It does not prove that a card is real.
   * Missing if there is no number, or if it is masked.
   */
  isNumberValid?: boolean;
}

export type AadhaarDocument = DocumentResult<'aadhaar', AadhaarFields>;
export type PanDocument = DocumentResult<'pan', PanFields>;
export type VoterIdDocument = DocumentResult<'voterId', VoterIdFields>;

/** A recognised document. Check `type` to know its fields. */
export type DocumentAnnotation = AadhaarDocument | PanDocument | VoterIdDocument;
