import { Component, OnDestroy, OnInit } from '@angular/core';
import { User } from 'firebase/auth';
import { PartyService, RsvpRecord } from '../party.service';
import { HELP_KEYS, HelpKey, PARTY_LANGS, PARTY_TEXTS, PartyLang, PartyTexts } from '../party.texts';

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

  lang: PartyLang;
  user: User | null = null;
  authReady = false;
  loading = false;
  noAccess = false;
  loadError = false;

  rows: RsvpRecord[] = [];
  totals = { replies: 0, satYes: 0, satMaybe: 0, satNo: 0, friday: 0 };
  helpGroups: HelpGroup[] = [];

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
