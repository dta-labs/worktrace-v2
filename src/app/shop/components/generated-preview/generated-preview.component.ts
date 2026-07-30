import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges, isDevMode } from '@angular/core';
import { BuilderKind, ConnectionType, FabricationPiece, HorizontalDirection, TransitionVariant, VerticalDirection } from '../../models/shop.models';
import { buildRectangularDuctGeometry } from './rectangular-duct-geometry';

@Component({
  selector: 'app-generated-preview',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './generated-preview.component.html',
  styleUrl: './generated-preview.component.scss'
})
export class GeneratedPreviewComponent implements OnChanges {
  readonly Math = Math;

  @Input() piece?: FabricationPiece;
  @Input() pieceIndex?: number;
  @Input() kind: BuilderKind = 'generic';
  @Input() layout: 'builder' | 'approval' = 'builder';
  @Input() printMode = false;
  @Input() compactMode = false;
  @Input() image = '';
  @Input() dimensions: Record<string, string | number> = {};
  @Input() variant: TransitionVariant | string = 'Centered';
  @Input() inletConnection: ConnectionType = 'TDF';
  @Input() outletConnection: ConnectionType = 'S&D';
  @Input() horizontalDirection: HorizontalDirection = 'Right';
  @Input() verticalDirection: VerticalDirection = 'Up';

  svgUid = this.randomUid();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['piece'] || changes['pieceIndex']) {
      this.updateSvgUid();
      if (isDevMode()) {
        console.debug('[GeneratedPreview] input changed', {
          id: this.piece?.id,
          width: this.n('width', 0),
          height: this.n('height', 0),
          length: this.n('length', 0)
        });
      }
    }
  }

  get renderKind(): BuilderKind {
    return this.piece?.builderKind ?? this.kind;
  }

  get renderVariant(): TransitionVariant | string {
    return this.piece?.variant ?? this.variant;
  }

  get renderInletConnection(): ConnectionType {
    return this.piece?.inletConnection ?? this.inletConnection;
  }

  get renderOutletConnection(): ConnectionType {
    return this.piece?.outletConnection ?? this.outletConnection;
  }

  get renderHorizontalDirection(): HorizontalDirection {
    return this.piece?.horizontalDirection ?? this.horizontalDirection;
  }

  get renderVerticalDirection(): VerticalDirection {
    return this.piece?.verticalDirection ?? this.verticalDirection;
  }

  d(k: string, f: string | number = '') {
    return this.piece?.dimensions?.[k] ?? this.dimensions?.[k] ?? f;
  }

  n(k: string, fallback = 0): number {
    const parsed = Number(this.d(k, fallback));
    return Number.isFinite(parsed) ? parsed : fallback;
  }


  get offsetX() {
    return Number(this.d('offsetX', 0) || 0);
  }

  get offsetY() {
    return Number(this.d('offsetY', 0) || 0);
  }

  get offsetDescription() {
    const parts: string[] = [];
    if (this.offsetX) parts.push(`X=${this.offsetX}"`);
    if (this.offsetY) parts.push(`Y=${this.offsetY}"`);
    return parts.length ? parts.join(' / ') : 'None';
  }



  get dx() {
    const x = this.offsetX;
    if (this.renderHorizontalDirection === 'Left') return -x * 3;
    return x * 3;
  }

  get dy() {
    const y = this.offsetY;
    if (this.renderVerticalDirection === 'Up') return -y * 6;
    return y * 6;
  }

  get directionDescription() {
    const parts: string[] = [];
    // Only show direction if offset value is > 0
    if (this.offsetX > 0) parts.push(`${this.offsetX}" ${this.renderHorizontalDirection}`);
    if (this.offsetY > 0) parts.push(`${this.offsetY}" ${this.renderVerticalDirection}`);
    return parts.length ? parts.join(' / ') : 'None';
  }


  get transitionShape() {
    return {
      centered: this.renderVariant === 'Centered',
      flatTop: this.renderVariant === 'Flat Top',
      flatBottom: this.renderVariant === 'Flat Bottom',
      flatLeft: this.renderVariant === 'Flat Left',
      flatRight: this.renderVariant === 'Flat Right',
      offsetLeft: this.renderVariant === 'Offset Left',
      offsetRight: this.renderVariant === 'Offset Right',
      offsetUp: this.renderVariant === 'Offset Up',
      offsetDown: this.renderVariant === 'Offset Down'
    };
  }

  get isApprovalLayout(): boolean {
    return this.layout === 'approval';
  }

  get straightGeometry() {
    return buildRectangularDuctGeometry({
      widthA: this.n('width', 0),
      heightB: this.n('height', 0),
      lengthL: this.n('length', 0),
      viewportWidth: 520,
      viewportHeight: 340
    });
  }

  get frontSmallY() {
    if (this.renderVariant === 'Flat Top') return 85;
    if (this.renderVariant === 'Flat Bottom') return 155;
    if (this.renderVariant === 'Offset Up') return 75;
    if (this.renderVariant === 'Offset Down') return 165;
    return 120;
  }

  get topSmallX() {
    if (this.renderVariant === 'Flat Left') return 185;
    if (this.renderVariant === 'Flat Right') return 265;
    if (this.renderVariant === 'Offset Left') return 165;
    if (this.renderVariant === 'Offset Right') return 285;
    return 225;
  }

  private updateSvgUid(): void {
    const stableId = this.piece?.id?.trim();
    if (stableId) {
      this.svgUid = `piece-${stableId}`;
      return;
    }
    if (typeof this.pieceIndex === 'number' && Number.isFinite(this.pieceIndex)) {
      this.svgUid = `piece-index-${this.pieceIndex}`;
      return;
    }
    this.svgUid = this.randomUid();
  }

  private randomUid(): string {
    const random = Math.random().toString(36).slice(2, 10);
    return `piece-${random}`;
  }
}
