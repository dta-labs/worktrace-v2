import { inject, Injectable, isDevMode } from '@angular/core';
import { Firestore, doc, docData } from '@angular/fire/firestore';
import { filter, firstValueFrom, map, Observable, shareReplay, switchMap, take } from 'rxjs';
import { UserAccessService, UserAccessState } from './user-access.service';

export interface ShopPricingPermissions {
  viewPricingCatalog: boolean;
  managePricingCatalog: boolean;
  editMaterialRates: boolean;
  editInsulationRates: boolean;
}

@Injectable({ providedIn: 'root' })
export class ShopPricingAdminService {
  private readonly firestore = inject(Firestore);
  private readonly userAccess = inject(UserAccessService);

  readonly permissions$: Observable<ShopPricingPermissions> = this.userAccess.access$.pipe(
    filter(access => access.uid !== null),
    switchMap(access => docData(doc(this.firestore, 'users', access.uid!)).pipe(
      map(profile => this.buildPermissions(access, profile as Record<string, unknown>))
    )),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  async getPermissions(): Promise<ShopPricingPermissions> {
    try {
      return await firstValueFrom(this.permissions$.pipe(take(1)));
    } catch {
      return this.emptyPermissions();
    }
  }

  private buildPermissions(access: UserAccessState, data: Record<string, unknown>): ShopPricingPermissions {
    const isActive = data['active'] !== false;
    const permissions = (data['permissions'] as Record<string, unknown> | undefined) ?? {};
    const shopPermissionRaw = permissions['shop'];
    const shopPermissions = (shopPermissionRaw as Record<string, unknown> | undefined) ?? {};
    const explicitShopCatalogPermission = this.asBoolean(shopPermissions['managePricingCatalog'])
      || this.asBoolean(shopPermissions['manage']);
    const existingSettingsAdminAccess = access.isAdmin || access.screenAccess.settings;
    const canManageShopCatalog = isActive && (existingSettingsAdminAccess || explicitShopCatalogPermission);

    if (isDevMode()) {
      console.debug('[SHOP CONFIG FRONTEND AUTH]', {
        profileLoaded: true,
        role: data['role'],
        normalizedRole: access.role.toUpperCase(),
        permissions: data['permissions'],
        screenAccess: data['screenAccess'],
        existingSettingsAdminAccess,
        explicitShopCatalogPermission,
        canManageShopCatalog
      });
    }

    return {
      viewPricingCatalog: isActive && (
        existingSettingsAdminAccess
        || access.screenAccess.shop
        || this.asBoolean(shopPermissionRaw)
        || this.asBoolean(shopPermissions['viewPricingCatalog'])
        || this.asBoolean(shopPermissions['view'])
        || explicitShopCatalogPermission
      ),
      managePricingCatalog: canManageShopCatalog,
      editMaterialRates: isActive && (existingSettingsAdminAccess || explicitShopCatalogPermission || this.asBoolean(shopPermissions['editMaterialRates'])),
      editInsulationRates: isActive && (existingSettingsAdminAccess || explicitShopCatalogPermission || this.asBoolean(shopPermissions['editInsulationRates']))
    };
  }

  private emptyPermissions(): ShopPricingPermissions {
    return {
      viewPricingCatalog: false,
      managePricingCatalog: false,
      editMaterialRates: false,
      editInsulationRates: false
    };
  }

  async isCurrentUserAdmin(): Promise<boolean> {
    try {
      const permissions = await firstValueFrom(this.permissions$.pipe(take(1)));
      return permissions.managePricingCatalog;
    } catch {
      return false;
    }
  }

  private asBoolean(value: unknown): boolean {
    return value === true;
  }
}
