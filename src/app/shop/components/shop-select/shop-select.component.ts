import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

export interface ShopSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

@Component({
  selector: 'app-shop-select',
  standalone: true,
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './shop-select.component.html',
  styleUrls: ['./shop-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShopSelectComponent {
  @Input() label?: string;
  @Input() placeholder = 'Select';
  @Input() value?: string | null = '';
  @Input() disabled = false;
  @Input() options: ShopSelectOption[] = [];

  @Output() valueChange = new EventEmitter<string>();

  onSelectionChange(value: string): void {
    this.valueChange.emit(value);
  }
}
