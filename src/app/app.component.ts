import { Location } from '@angular/common';
import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent {
  title = 'cookbook';

  constructor(private location: Location) {}

  /** Pages with their own full-screen look (no navbar, no container). */
  get standalonePage(): boolean {
    const path = this.location.path().toLowerCase();
    return path.startsWith('/etti50') || path.startsWith('/ettisparty');
  }
}
