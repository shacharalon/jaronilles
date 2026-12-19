import { Component, OnDestroy, OnInit } from '@angular/core';
import { User } from 'firebase/auth';
import { Coming, PartyService, RsvpData, RsvpRecord } from '../party.service';
import { HELP_KEYS, HelpKey, PARTY_LANGS, PARTY_TEXTS, PartyLang, PartyTexts } from '../party.texts';

type EditableField = Exclude<keyof RsvpData, 'lang'>;

const EDITABLE_FIELDS: EditableField[] = [
  'firstName', 'lastName', 'saturday', 'saturdayCount', 'friday', 'fridayCount', 'arrival', 'help', 'helpOther', 'note'
];

interface HelpGroup {
  key: HelpKey | 'other';
  label: string;
  names: string[];
}

@Component({
  selector: 'app-party-admin',
  templateUrl: './party-admin.component.html'
})
export class PartyAdminComponent implements OnInit, OnDestroy {
  readonly langs = PARTY_LANGS;
  readonly helpKeys = HELP_KEYS;
  readonly comingOptions: Coming[] = ['yes', 'maybe', 'no'];

  lang: PartyLang;
  user: User | null = null;
  authReady = false;
  loading = false;
  noAccess = false;
  loadError = false;

  rows: RsvpRecord[] = [];
  totals = { replies: 0, satYes: 0, satMaybe: 0, satNo: 0, friday: 0 };
  helpGroups: HelpGroup[] = [];

  /** The answer being corrected, and the working copy shown in the edit form. */
  editing: RsvpRecord | null = null;
  draft: RsvpData | null = null;
  editSaving = false;
  editError: '' | 'save' | 'conflict' | 'name' = '';
  savedName = '';
  deletedName = '';
  deleteError = false;
  deletingId = '';

  private unsubscribe?: () => void;

  constructor(private party: PartyService) {
    this.lang = party.initialLang();
  }

  get t(): PartyTexts {
    return PARTY_TEXTS[this.lang];
  }

  get a() {
    return this.t.admin;
  }

  ngOnInit() {
    document.title = this.a.title;
    this.unsubscribe = this.party.watchUser(user => {
      this.user = user;
      this.authReady = true;
      this.rows = [];
      this.noAccess = false;
      if (user) {
        this.refresh();
      }
    });
  }

  ngOnDestroy() {
    this.unsubscribe?.();
  }

  setLang(lang: PartyLang) {
    this.lang = lang;
    this.party.storeLang(lang);
    this.computeHelp();
  }

  async signIn() {
    try {
      await this.party.signIn();
    } catch {
      // popup closed or blocked: nothing to do
    }
  }

  signOut() {
    this.party.signOut();
  }

  async refresh() {
    this.loading = true;
    this.loadError = false;
    this.noAccess = false;
    try {
      const rows = await this.party.loadAll();
      rows.sort((x, y) =>
        `${x.lastName} ${x.firstName}`.localeCompare(`${y.lastName} ${y.firstName}`, this.lang)
      );
      this.rows = rows;
      this.computeTotals();
      this.computeHelp();
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code === 'permission-denied') {
        this.noAccess = true;
      } else {
        this.loadError = true;
      }
    } finally {
      this.loading = false;
    }
  }

  // ---- correcting an answer -----------------------------------------------

  async remove(r: RsvpRecord) {
    if (this.deletingId || !confirm(`${this.a.deleteConfirm}\n\n${this.name(r)}`)) {
      return;
    }
    this.deletingId = r.id;
    this.deleteError = false;
    this.savedName = '';
    this.deletedName = '';
    try {
      await this.party.adminDelete(r.id);
      if (this.editing?.id === r.id) {
        this.cancelEdit();
      }
      this.deletedName = this.name(r);
      await this.refresh();
    } catch {
      this.deleteError = true;
    } finally {
      this.deletingId = '';
    }
  }

  startEdit(r: RsvpRecord) {
    this.deletedName = '';
    this.deleteError = false;
    this.editing = r;
    this.draft = { ...r, help: [...r.help] };
    if (this.draft.saturday !== 'no' && this.draft.saturdayCount < 1) {
      this.draft.saturdayCount = 1;
    }
    if (this.draft.fridayCount < 1) {
      this.draft.fridayCount = 1;
    }
    this.editError = '';
    this.savedName = '';
  }

  cancelEdit() {
    this.editing = null;
    this.draft = null;
    this.editError = '';
  }

  setComing(value: Coming) {
    if (!this.draft) return;
    this.draft.saturday = value;
    if (value !== 'no' && this.draft.saturdayCount < 1) {
      this.draft.saturdayCount = 1;
    }
  }

  setFriday(value: boolean) {
    if (!this.draft) return;
    this.draft.friday = value;
    if (value && this.draft.fridayCount < 1) {
      this.draft.fridayCount = Math.max(1, this.draft.saturdayCount);
    }
  }

  step(field: 'saturdayCount' | 'fridayCount', delta: number) {
    if (!this.draft) return;
    this.draft[field] = Math.min(20, Math.max(1, this.draft[field] + delta));
  }

  toggleHelp(key: HelpKey) {
    if (!this.draft) return;
    const help = this.draft.help;
    this.draft.help = help.includes(key) ? help.filter(k => k !== key) : [...help, key];
  }

  /** Fields whose value differs from what the guest saved. Only these are written. */
  get changedFields(): EditableField[] {
    if (!this.editing || !this.draft) return [];
    const before = this.normalize(this.editing);
    const after = this.normalize(this.draft);
    return EDITABLE_FIELDS.filter(f => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  }

  fieldLabel(f: EditableField): string {
    const labels: Record<EditableField, string> = {
      firstName: this.t.firstName,
      lastName: this.t.lastName,
      saturday: this.a.sat,
      saturdayCount: `${this.a.sat} (${this.a.persons})`,
      friday: this.a.fri,
      fridayCount: `${this.a.fri} (${this.a.persons})`,
      arrival: this.a.arrival,
      help: this.a.help,
      helpOther: this.t.helpOther,
      note: this.a.note
    };
    return labels[f];
  }

  get changedLabels(): string {
    return this.changedFields.map(f => this.fieldLabel(f)).join(', ');
  }

  async saveEdit() {
    if (!this.editing || !this.draft || this.editSaving) return;
    const after = this.normalize(this.draft);
    if (!after.firstName || !after.lastName) {
      this.editError = 'name';
      return;
    }
    const fields = this.changedFields;
    if (!fields.length) {
      this.cancelEdit();
      return;
    }
    const changes: Record<string, unknown> = {};
    for (const f of fields) {
      changes[f] = after[f];
    }

    this.editSaving = true;
    this.editError = '';
    try {
      const result = await this.party.adminUpdate(this.editing.id, this.editing.updatedAt, changes);
      if (result === 'conflict') {
        this.editError = 'conflict';
        return;
      }
      this.savedName = `${after.firstName} ${after.lastName}`;
      this.editing = null;
      this.draft = null;
      await this.refresh();
    } catch {
      this.editError = 'save';
    } finally {
      this.editSaving = false;
    }
  }

  /** Reload the list and reopen the same answer with the guest's latest data. */
  async reloadEdited() {
    const id = this.editing?.id;
    this.cancelEdit();
    await this.refresh();
    const fresh = this.rows.find(r => r.id === id);
    if (fresh) {
      this.startEdit(fresh);
    }
  }

  /** Same clean-up the guest form does before saving. */
  private normalize(d: RsvpData): Record<EditableField, unknown> {
    const help = this.helpKeys.filter(k => d.help.includes(k));
    return {
      firstName: d.firstName.trim().slice(0, 60),
      lastName: d.lastName.trim().slice(0, 60),
      saturday: d.saturday,
      saturdayCount: d.saturday === 'no' ? 0 : Math.round(d.saturdayCount),
      friday: d.friday,
      fridayCount: d.friday ? Math.round(d.fridayCount) : 0,
      arrival: d.arrival.trim().slice(0, 200),
      help,
      helpOther: d.helpOther.trim().slice(0, 500),
      note: d.note.trim().slice(0, 1000)
    };
  }

  name(r: RsvpRecord): string {
    return `${r.firstName} ${r.lastName}`;
  }

  comingLabel(r: RsvpRecord): string {
    return r.saturday === 'yes' ? this.t.yes : r.saturday === 'maybe' ? this.t.maybe : this.t.no;
  }

  helpText(r: RsvpRecord): string {
    const parts = r.help.map(k => this.t.help[k]).filter(Boolean);
    if (r.helpOther) {
      parts.push(r.helpOther);
    }
    return parts.join(' · ');
  }

  exportCsv() {
    const t = this.t;
    const header = [t.firstName, t.lastName, this.a.sat, this.a.persons, this.a.fri, this.a.persons, this.a.arrival, this.a.help, this.a.note, this.a.updated];
    const lines = this.rows.map(r => [
      r.firstName,
      r.lastName,
      this.comingLabel(r),
      r.saturday === 'no' ? 0 : r.saturdayCount,
      r.friday ? t.friYes : t.friNo,
      r.friday ? r.fridayCount : 0,
      r.arrival,
      this.helpText(r),
      r.note,
      r.updatedAt ? r.updatedAt.toLocaleString('de-CH') : ''
    ]);
    const csv = [header, ...lines]
      .map(cols => cols.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    // BOM so Excel opens Hebrew text correctly
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'etti50-rsvps.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  private computeTotals() {
    const sum = (list: RsvpRecord[], f: (r: RsvpRecord) => number) => list.reduce((n, r) => n + f(r), 0);
    this.totals = {
      replies: this.rows.length,
      satYes: sum(this.rows.filter(r => r.saturday === 'yes'), r => r.saturdayCount),
      satMaybe: sum(this.rows.filter(r => r.saturday === 'maybe'), r => r.saturdayCount),
      satNo: this.rows.filter(r => r.saturday === 'no').length,
      friday: sum(this.rows.filter(r => r.friday), r => r.fridayCount)
    };
  }

  private computeHelp() {
    const groups: HelpGroup[] = HELP_KEYS.map(key => ({
      key,
      label: this.t.help[key],
      names: this.rows.filter(r => r.saturday !== 'no' || r.friday).filter(r => r.help.includes(key)).map(r => this.name(r))
    }));
    groups.push({
      key: 'other',
      label: this.t.helpOther,
      names: this.rows.filter(r => r.helpOther).map(r => `${this.name(r)}: ${r.helpOther}`)
    });
    this.helpGroups = groups;
  }
}
