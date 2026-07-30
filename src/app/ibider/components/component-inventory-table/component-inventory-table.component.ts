import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatTableModule } from '@angular/material/table';
import { AiComponentItem } from '../../models/estimator.types';
import { EstimateExportService } from '../../services/estimate-export.service';

@Component({
  selector: 'ibider-component-inventory-table',
  imports: [MatCardModule, MatChipsModule, MatTableModule],
  template: `
    <mat-card appearance="outlined" class="inventory-card">
      <mat-card-header>
        <mat-card-title>{{ title }}</mat-card-title>
        <mat-card-subtitle>{{ subtitle }}</mat-card-subtitle>
      </mat-card-header>
      <mat-card-content class="table-scroll">
        <table mat-table [dataSource]="items">
          <ng-container matColumnDef="type"><th mat-header-cell *matHeaderCellDef>Tipo</th><td mat-cell *matCellDef="let item">{{ item.type }}</td></ng-container>
          <ng-container matColumnDef="dimensions"><th mat-header-cell *matHeaderCellDef>Dimensiones (A × H × L)</th><td mat-cell *matCellDef="let item">{{ dimensions(item) }}</td></ng-container>
          <ng-container matColumnDef="thickness"><th mat-header-cell *matHeaderCellDef>Espesor</th><td mat-cell *matCellDef="let item">{{ item.thickness || '—' }}</td></ng-container>
          <ng-container matColumnDef="material"><th mat-header-cell *matHeaderCellDef>Material</th><td mat-cell *matCellDef="let item">{{ item.material_code || item.material || '—' }}</td></ng-container>
          <ng-container matColumnDef="connection"><th mat-header-cell *matHeaderCellDef>Conexión entrada/salida</th><td mat-cell *matCellDef="let item">{{ item.connection_in || '—' }} / {{ item.connection_out || '—' }}</td></ng-container>
          <ng-container matColumnDef="system"><th mat-header-cell *matHeaderCellDef>Sistema o VAV</th><td mat-cell *matCellDef="let item">{{ item.system || '—' }}</td></ng-container>
          <ng-container matColumnDef="quantity"><th mat-header-cell *matHeaderCellDef>Cantidad</th><td mat-cell *matCellDef="let item"><mat-chip>{{ item.quantity }} {{ item.unit || 'ea' }}</mat-chip></td></ng-container>
          <ng-container matColumnDef="source"><th mat-header-cell *matHeaderCellDef>Procedencia</th><td mat-cell *matCellDef="let item">{{ source(item) }}</td></ng-container>
          <ng-container matColumnDef="annotation"><th mat-header-cell *matHeaderCellDef>Anotación literal</th><td mat-cell *matCellDef="let item">{{ item.raw_annotation || '—' }}</td></ng-container>
          <ng-container matColumnDef="notes"><th mat-header-cell *matHeaderCellDef>Notas</th><td mat-cell *matCellDef="let item">{{ item.notes || item.plan_reference || '—' }}</td></ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns"></tr>
        </table>
      </mat-card-content>
    </mat-card>
  `,
  styles: [`
    :host { box-sizing: border-box; display: block; width: 100%; max-width: 100%; min-width: 0; overflow: hidden; }
    .inventory-card { box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; margin: 16px 0; overflow: hidden; }
    .table-scroll { box-sizing: border-box; display: block; width: 100%; max-width: 100%; min-width: 0; overflow-x: auto; padding-top: 16px; }
    table { min-width: 1100px; width: 100%; }
    th { white-space: nowrap; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComponentInventoryTableComponent {
  private readonly formatter = inject(EstimateExportService);
  @Input({ required: true }) title = '';
  @Input() subtitle = '';
  @Input() items: AiComponentItem[] = [];
  readonly columns = ['type', 'dimensions', 'thickness', 'material', 'connection', 'system', 'quantity', 'source', 'annotation', 'notes'];
  dimensions(item: AiComponentItem): string { return this.formatter.dimensions(item); }
  source(item: AiComponentItem): string { return this.formatter.source(item); }
}
