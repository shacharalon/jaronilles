import { Injectable, NgZone } from '@angular/core';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Firestore,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  serverTimestamp,
  setDoc
} from 'firebase/firestore';
import { Auth, GoogleAuthProvider, User, getAuth, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { HelpKey, PartyLang, PARTY_TEXTS } from './party.texts';

// Same project as the analytics snippet in index.html. These values are public by design;
// access is controlled by firestore.rules.
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCT9z5XIId9-P38I4RC_W1Nf4XKWDho8VU',
  authDomain: 'jaronilles-1975.firebaseapp.com',
  projectId: 'jaronilles-1975',
  storageBucket: 'jaronilles-1975.firebasestorage.app',
  messagingSenderId: '811255739438',
  appId: '1:811255739438:web:c65cf05cec32175a2edbbf'
};

export const RSVP_COLLECTION = 'etti50_rsvps';
const ID_KEY = 'etti50-rsvp-id';
const LANG_KEY = 'etti50-lang';

export type Coming = 'yes' | 'maybe' | 'no';

export interface RsvpData {
  firstName: string;
  lastName: string;
  saturday: Coming;
  saturdayCount: number;
  friday: boolean;
  fridayCount: number;
  arrival: string;
  help: HelpKey[];
  helpOther: string;
  note: string;
  lang: PartyLang;
}

export interface RsvpRecord extends RsvpData {
  id: string;
  updatedAt: Date | null;
}

@Injectable()
export class PartyService {
  private readonly app: FirebaseApp = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  private readonly db: Firestore = getFirestore(this.app);
  private authInstance?: Auth;

  constructor(private zone: NgZone) {}

  // ---- language -------------------------------------------------------------

  initialLang(): PartyLang {
    try {
      const stored = localStorage.getItem(LANG_KEY);
      if (stored && stored in PARTY_TEXTS) {
        return stored as PartyLang;
      }
    } catch {
      // storage unavailable: keep the default
    }
    return 'he';
  }

  storeLang(lang: PartyLang) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore
    }
  }

  // ---- the guest's own answer ---------------------------------------------

  /** The guest's secret id: from the personal link, else remembered on this device. */
  storedId(): string | null {
    try {
      return localStorage.getItem(ID_KEY);
    } catch {
      return null;
    }
  }

  rememberId(id: string) {
    try {
      localStorage.setItem(ID_KEY, id);
    } catch {
      // ignore: the personal link still works
    }
  }

  newId(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => chars[b % chars.length]).join('');
  }

  async load(id: string): Promise<RsvpData | null> {
    const snap = await getDoc(doc(this.db, RSVP_COLLECTION, id));
    return snap.exists() ? this.toData(snap.data()) : null;
  }

  async save(id: string, data: RsvpData, isNew: boolean): Promise<void> {
    const payload: Record<string, unknown> = { ...data, updatedAt: serverTimestamp() };
    if (isNew) {
      payload['createdAt'] = serverTimestamp();
    }
    await setDoc(doc(this.db, RSVP_COLLECTION, id), payload, { merge: true });
  }

  // ---- admin ----------------------------------------------------------------

  private get auth(): Auth {
    this.authInstance ??= getAuth(this.app);
    return this.authInstance;
  }

  watchUser(callback: (user: User | null) => void): () => void {
    return onAuthStateChanged(this.auth, user => this.zone.run(() => callback(user)));
  }

  signIn() {
    return signInWithPopup(this.auth, new GoogleAuthProvider());
  }

  signOut() {
    return signOut(this.auth);
  }

  async loadAll(): Promise<RsvpRecord[]> {
    const snap = await getDocs(collection(this.db, RSVP_COLLECTION));
    return snap.docs.map(d => {
      const raw = d.data();
      const updated = raw['updatedAt'];
      return {
        ...this.toData(raw),
        id: d.id,
        updatedAt: updated instanceof Timestamp ? updated.toDate() : null
      };
    });
  }

  /**
   * Admin correction of one answer: writes only the given fields (plus updatedAt), so
   * everything else in the document stays exactly as the guest left it.
   * Returns 'conflict' without writing if the guest changed the answer after `loadedAt`.
   */
  async adminUpdate(id: string, loadedAt: Date | null, changes: Record<string, unknown>): Promise<'ok' | 'conflict'> {
    const ref = doc(this.db, RSVP_COLLECTION, id);
    return runTransaction<'ok' | 'conflict'>(this.db, async tx => {
      const snap = await tx.get(ref);
      const current = snap.data()?.['updatedAt'];
      const currentMs = current instanceof Timestamp ? current.toMillis() : null;
      if (!snap.exists() || currentMs !== (loadedAt ? loadedAt.getTime() : null)) {
        return 'conflict';
      }
      tx.update(ref, { ...changes, updatedAt: serverTimestamp() });
      return 'ok';
    });
  }

  /** Admin only (see firestore.rules): removes one answer for good. */
  async adminDelete(id: string): Promise<void> {
    await deleteDoc(doc(this.db, RSVP_COLLECTION, id));
  }

  private toData(raw: Record<string, unknown>): RsvpData {
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    const num = (v: unknown) => (typeof v === 'number' ? v : 0);
    const saturday = raw['saturday'];
    const lang = raw['lang'];
    return {
      firstName: str(raw['firstName']),
      lastName: str(raw['lastName']),
      saturday: saturday === 'yes' || saturday === 'maybe' || saturday === 'no' ? saturday : 'maybe',
      saturdayCount: num(raw['saturdayCount']),
      friday: raw['friday'] === true,
      fridayCount: num(raw['fridayCount']),
      arrival: str(raw['arrival']),
      help: Array.isArray(raw['help']) ? (raw['help'] as HelpKey[]) : [],
      helpOther: str(raw['helpOther']),
      note: str(raw['note']),
      lang: typeof lang === 'string' && lang in PARTY_TEXTS ? (lang as PartyLang) : 'he'
    };
  }
}
