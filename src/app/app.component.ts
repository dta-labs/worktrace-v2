import { Component, inject, OnInit } from '@angular/core';
import { RouterOutlet, RouterLink } from '@angular/router';
// Importaciones nativas de Angular Material para M3
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';

import { ThemeService } from "@app/core/theme/theme.service";

@Component({
    selector: 'app-root',
    imports: [
        RouterOutlet,
        RouterLink,
        MatToolbarModule, // Requerido para <mat-toolbar>
        MatButtonModule   // Requerido para mat-button y mat-flat-button
    ],
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit {
    private themeService: ThemeService = inject(ThemeService);

    ngOnInit(): void {
        this.themeService.initFromStorage();
    }
}