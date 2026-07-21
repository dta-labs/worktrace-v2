import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, inject } from '@angular/core';

export interface ShopSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

@Component({
  selector: 'app-shop-select',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './shop-select.component.html',
  styleUrls: ['./shop-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShopSelectComponent implements OnDestroy {
  private readonly elementRef = inject(ElementRef) as ElementRef<HTMLElement>;

  @Input() label?: string;
  @Input() placeholder = 'Select';
  @Input() value?: string | null = '';
  @Input() disabled = false;
  @Input() options: ShopSelectOption[] = [];

  @Output() valueChange = new EventEmitter<string>();

  open = false;

  private readonly onDocumentClick = (event: MouseEvent) => {
    if (!this.open) {
      return;
    }

    const target = event.target as Node | null;
    if (target && !this.elementRef.nativeElement.contains(target)) {
      this.open = false;
    }
  };

  constructor() {
    document.addEventListener('click', this.onDocumentClick, true);
  }

  ngOnDestroy(): void {
    document.removeEventListener('click', this.onDocumentClick, true);
  }

  toggle(): void {
    if (this.disabled) {
      return;
    }

    this.open = !this.open;
  }

  close(): void {
    this.open = false;
  }

  select(option: ShopSelectOption): void {
    if (option.disabled) {
      return;
    }

    this.valueChange.emit(option.value);
    this.open = false;
  }

  selectFromMouse(event: MouseEvent, option: ShopSelectOption): void {
    event.preventDefault();
    this.select(option);
  }

  selectFromKeyboard(event: KeyboardEvent, option: ShopSelectOption): void {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    this.select(option);
  }

  get displayValue(): string {
    if (!this.value?.toString()?.trim()) {
      return this.placeholder;
    }

    return this.options.find(option => option.value === this.value)?.label ?? this.value.toString();
  }
}
