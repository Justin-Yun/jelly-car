// Shared record shapes for the Ioniq 5 tracker.

export type Certified = 'Hyundai Certified' | 'Used';
export type SellerType = 'dealer' | 'private';
export type TitleStatus = 'clean' | 'branded' | 'unknown';
export type DedupedBy = 'vin' | 'miles' | null;
/** Hand-set state for a listing. "skip" = not interested. */
export type Mark = 'unchecked' | 'yes' | 'no' | 'skip';

export interface SourceRef {
  name: string;
  url: string | null;
  listingId?: string | null;
  price: number | null;
  lastSeen?: string;
  /** Set at build time: this site's latest run no longer showed the car, so its link may be dead. */
  old?: boolean;
}

export interface PricePoint { date: string; price: number }

/** One stored listing in dev/data/ioniq5/listings.json. */
export interface Listing {
  id: string;
  vin: string | null;
  year: number | null;
  trim: string | null;
  price: number | null;
  miles: number | null;
  certified: string;
  seller: string | null;
  sellerType: SellerType;
  sellerAddress: string | null;
  sellerPhone: string | null;
  distanceMiles: number | null;
  color: string | null;
  source: string;
  url: string | null;
  sources: SourceRef[];
  accidentReported: boolean | null;
  titleStatus: TitleStatus;
  historyVerified: boolean;
  priceDrop: boolean | number;
  firstSeen: string | null;
  lastSeen: string | null;
  /** Date a listing page was checked and showed the car sold. Hides it until a site shows it again. */
  soldOn?: string | null;
  notes: string[];
  priceHistory: PricePoint[];
  dedupedBy: DedupedBy;
}

/** One Hyundai dealer in dev/dealers.json (the dealer-site scan). */
export interface Dealer {
  key: string; name: string; city: string; site: string; usedUrl: string;
  /** From the local dealer-distances.json, never from the tracked list. */
  distanceMiles: number | null;
  /** Hand-picked dealers outside the 60-mile rule (dealer-site rows only). */
  skipDistanceCheck?: boolean;
  note?: string;
}

/** A record as a browser extractor returns it, before merging. */
export interface IncomingRecord {
  title?: string | null;
  vin: string | null;
  year: number | null;
  trim?: string | null;
  price: number | null;
  miles: number | null;
  certified?: string;
  condition?: 'used' | 'new';
  seller?: string | null;
  sellerType?: SellerType;
  sellerAddress?: string | null;
  sellerPhone?: string | null;
  distanceMiles: number | null;
  color?: string | null;
  source: string;
  url: string | null;
  sources: SourceRef[];
  vhr?: string[] | null;
  badges?: { priceDrop: boolean | number };
  notes?: string[];
  dedupedBy?: DedupedBy;
  collectedAt?: string;
}

export interface ScoreParts {
  price: number;
  miles: number;
  certified: number;
  year: number;
}

export interface ScoredListing extends Listing {
  score: number;
  scoreParts: ScoreParts;
  why: string;
  /** Set at build: missing from every site's latest run, so the page hides it. */
  gone?: boolean;
}

export interface SourceStatus {
  status: 'ok' | 'stale' | 'blocked' | 'error';
  collectedAt?: string | null;
  count?: number;
  message?: string;
}

export interface ListingsFile {
  /** marketMedian: median price of the last full day's batch, before the score filter. */
  meta: { updatedAt: string | null; sources: Record<string, SourceStatus>; rejectedVins: string[]; marketMedian?: number | null };
  listings: Listing[];
}

export interface MarksFile { version: 1; marks: Record<string, Mark>; favs?: string[] }

export interface PageData {
  builtAt: string;
  sections: {
    ioniq5: {
      meta: { updatedAt: string | null; sources: Record<string, SourceStatus> };
      median: number | null;
      listings: ScoredListing[];
      marks: Record<string, Mark>;
      favs: string[];
    };
  };
}

/** One car on the public page. An allow list: nothing reaches that page unless it is named here. */
export interface PublicCar {
  key: string; year: number | null; price: number | null; miles: number | null;
  certified: boolean; dealer: string; color: string | null; score: number; why: string;
  priceDrop: number | boolean; historyVerified: boolean; possibleDuplicate: boolean;
  notes: string[]; links: { label: string; url: string }[];
}

export interface PublicData { updatedOn: string | null; cars: PublicCar[] }
