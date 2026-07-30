import { inject, Injectable } from '@angular/core';
import { Firestore, doc, docData, serverTimestamp, setDoc } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { ShopPricingDefaults } from '../../shop/models/pricing-catalog.models';
import { DEFAULT_SHOP_PRICING_DEFAULTS } from '../../shop/libraries/pricing/default-shop-pricing-catalog';

@Injectable({ providedIn: 'root' })
export class ShopPricingSettingsService {
  private readonly fs = inject(Firestore);

  private ref() {
    return doc(this.fs, 'settings', 'shopPricingDefaults');
  }

  watch$(): Observable<ShopPricingDefaults> {
    return docData(this.ref()) as Observable<ShopPricingDefaults>;
  }

  async save(partial: Partial<ShopPricingDefaults>): Promise<void> {
    const payload = this.clean({ ...partial, updatedAt: serverTimestamp() });
    await setDoc(this.ref(), payload, { merge: true });
  }

  defaultsFallback(): ShopPricingDefaults {
    return DEFAULT_SHOP_PRICING_DEFAULTS;
  }

  private clean(value: unknown): unknown {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (Array.isArray(value)) {
      return value.map(item => this.clean(item)).filter(item => item !== undefined);
    }
    if (typeof value === 'object') {
      const objectValue = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(objectValue)) {
        const next = this.clean(objectValue[key]);
        if (next !== undefined) {
          out[key] = next;
        }
      }
      return out;
    }
    return value;
  }
}
