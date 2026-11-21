import { Component, OnDestroy, OnInit } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { Coming, PartyService, RsvpData } from '../party.service';
import {
  HELP_KEYS,
  HelpKey,
  MEMORY_PHOTOS,
  PARTY_LANGS,
  PARTY_START,
  PARTY_TEXTS,
  PartyLang,
  PartyTexts
} from '../party.texts';

type View = 'loading' | 'form' | 'done' | 'loadError';

@Component({
  selector: 'app-rsvp',
  templateUrl: './rsvp.component.html'
})
export class RsvpComponent implements OnInit, OnDestroy {
  readonly langs = PARTY_LANGS;
  readonly helpKeys = HELP_KEYS;
  readonly photos = MEMORY_PHOTOS;
  readonly comingOptions: Coming[] = ['yes', 'maybe', 'no'];

  countdown = { days: 0, hours: 0, minutes: 0, started: false };
  private timer?: ReturnType<typeof setInterval>;

  lang: PartyLang;
  view: View = 'loading';
  showInvitation = false;

  id: string | null = null;
  isNew = true;
  model: RsvpData;
  /** What is saved, shown in the summary. */
  saved: RsvpData | null = null;

  submitted = false;
  saving = false;
  saveError = false;
  copied = false;

  constructor(
    private party: PartyService,
    private route: ActivatedRoute,
    private router: Router,
    private meta: Meta
  ) {
    this.lang = party.initialLang();
    this.model = this.emptyModel();
  }

  ngOnDestroy() {
    clearInterval(this.timer);
    this.meta.removeTag('name="robots"');
  }

  scrollToRsvp() {
    document.getElementById('rsvp')?.scrollIntoView({ behavior: 'smooth' });
  }

  private tick() {
    const ms = PARTY_START.getTime() - Date.now();
    const minutes = Math.max(0, Math.floor(ms / 60000));
    this.countdown = {
      days: Math.floor(minutes / 1440),
      hours: Math.floor((minutes % 1440) / 60),
      minutes: minutes % 60,
      started: ms <= 0
    };
  }

  get t(): PartyTexts {
    return PARTY_TEXTS[this.lang];
  }

  get personalLink(): string {
    return `${location.origin}/etti50?id=${this.id}`;
  }

  get nameMissing(): boolean {
    return !this.model.firstName.trim() || !this.model.lastName.trim();
  }

  get comingMissing(): boolean {
    return !this.comingOptions.includes(this.model.saturday);
  }

  async ngOnInit() {
    this.applyLang();
    // unlisted page: keep it out of search engines
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.tick();
    this.timer = setInterval(() => this.tick(), 30000);

    const fromLink = this.route.snapshot.queryParamMap.get('id');
    if (fromLink && /^[A-Za-z0-9]{20,40}$/.test(fromLink)) {
      this.party.rememberId(fromLink);
      // keep the secret id out of the address bar (and out of screenshots)
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
    this.id = this.party.storedId();

    if (!this.id) {
      this.view = 'form';
      return;
    }
    try {
      const data = await this.party.load(this.id);
      if (data) {
        this.isNew = false;
        this.saved = data;
        this.model = { ...data, help: [...data.help] };
        this.view = 'done';
      } else {
        this.view = 'form';
      }
    } catch {
      this.view = 'loadError';
    }
  }

  setLang(lang: PartyLang) {
    this.lang = lang;
    this.model.lang = lang;
    this.party.storeLang(lang);
    this.applyLang();
  }

  setComing(value: Coming) {
    this.model.saturday = value;
    if (value !== 'no' && this.model.saturdayCount < 1) {
      this.model.saturdayCount = 1;
    }
  }

  setFriday(value: boolean) {
    this.model.friday = value;
    if (value && this.model.fridayCount < 1) {
      this.model.fridayCount = Math.max(1, this.model.saturdayCount);
    }
  }

  step(field: 'saturdayCount' | 'fridayCount', delta: number) {
    this.model[field] = Math.min(20, Math.max(1, this.model[field] + delta));
  }

  toggleHelp(key: HelpKey) {
    const help = this.model.help;
    this.model.help = help.includes(key) ? help.filter(k => k !== key) : [...help, key];
  }

  comingLabel(value: Coming, t: PartyTexts = this.t): string {
    return value === 'yes' ? t.yes : value === 'maybe' ? t.maybe : t.no;
  }

  helpSummary(data: RsvpData): string {
    const parts = data.help.map(k => this.t.help[k]).filter(Boolean);
    if (data.helpOther.trim()) {
      parts.push(data.helpOther.trim());
    }
    return parts.join(' · ');
  }

  thanks(data: RsvpData): string {
    return data.saturday === 'yes' ? this.t.thanksYes : data.saturday === 'maybe' ? this.t.thanksMaybe : this.t.thanksNo;
  }

  async submit() {
    this.submitted = true;
    this.saveError = false;
    if (this.nameMissing || this.comingMissing || this.saving) {
      return;
    }

    const data: RsvpData = {
      firstName: this.model.firstName.trim().slice(0, 60),
      lastName: this.model.lastName.trim().slice(0, 60),
      saturday: this.model.saturday,
      saturdayCount: this.model.saturday === 'no' ? 0 : Math.round(this.model.saturdayCount),
      friday: this.model.friday,
      fridayCount: this.model.friday ? Math.round(this.model.fridayCount) : 0,
      arrival: this.model.arrival.trim().slice(0, 200),
      help: this.model.help.filter(k => this.helpKeys.includes(k)),
      helpOther: this.model.helpOther.trim().slice(0, 500),
      note: this.model.note.trim().slice(0, 1000),
      lang: this.lang
    };

    const id = this.id ?? this.party.newId();
    this.saving = true;
    try {
      await this.party.save(id, data, this.isNew);
      this.id = id;
      this.party.rememberId(id);
      this.isNew = false;
      this.saved = data;
      this.submitted = false;
      this.view = 'done';
      window.scrollTo({ top: document.getElementById('rsvp')?.offsetTop ?? 0, behavior: 'smooth' });
    } catch {
      this.saveError = true;
    } finally {
      this.saving = false;
    }
  }

  edit() {
    if (this.saved) {
      this.model = { ...this.saved, help: [...this.saved.help], lang: this.lang };
      if (this.model.saturday !== 'no' && this.model.saturdayCount < 1) {
        this.model.saturdayCount = 1;
      }
      if (this.model.fridayCount < 1) {
        this.model.fridayCount = 1;
      }
    }
    this.view = 'form';
  }

  cancelEdit() {
    this.submitted = false;
    this.saveError = false;
    this.view = 'done';
  }

  async copyLink() {
    try {
      await navigator.clipboard.writeText(this.personalLink);
    } catch {
      const input = document.getElementById('personal-link') as HTMLInputElement | null;
      input?.select();
      document.execCommand('copy');
    }
    this.copied = true;
    setTimeout(() => (this.copied = false), 2000);
  }

  private applyLang() {
    document.documentElement.lang = this.lang;
    document.title = this.t.pageTitle;
  }

  private emptyModel(): RsvpData {
    return {
      firstName: '',
      lastName: '',
      saturday: '' as Coming,
      saturdayCount: 1,
      friday: false,
      fridayCount: 1,
      arrival: '',
      help: [],
      helpOther: '',
      note: '',
      lang: this.lang
    };
  }
}
