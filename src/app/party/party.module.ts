import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { RsvpComponent } from './rsvp/rsvp.component';
import { PartyAdminComponent } from './admin/party-admin.component';
import { PartyService } from './party.service';

// Lazy-loaded (see app-routing.module.ts) so the Firebase SDK is only downloaded on /etti50.
const routes: Routes = [
  { path: '', component: RsvpComponent },
  { path: 'admin', component: PartyAdminComponent }
];

@NgModule({
  declarations: [RsvpComponent, PartyAdminComponent],
  imports: [CommonModule, FormsModule, RouterModule.forChild(routes)],
  providers: [PartyService]
})
export class PartyModule {
  constructor() {
    loadFonts();
  }
}

function loadFonts() {
  const id = 'etti50-fonts';
  if (document.getElementById(id)) {
    return;
  }
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700&family=Rubik:wght@400;500;600;700&display=swap';
  document.head.appendChild(link);
}
