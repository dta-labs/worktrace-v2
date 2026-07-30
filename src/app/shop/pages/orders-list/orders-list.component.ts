import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, combineLatest, debounceTime, distinctUntilChanged, fromEvent, map, takeUntil } from 'rxjs';
import { FabricationOrder, FabricationOrderStatus, ShopOrderSource } from '../../models/shop.models';
import { OrderStoreService } from '../../services/order-store.service';
import { BidService } from '../../../services/bid.service';
import { ProjectService } from '../../../services/project.service';
import { Bid } from '../../../models/bid.model';
import { Project } from '../../../models/project.model';
import { ClientItem, ClientsService } from '../../../features/dashboard/pages/construction/bids/clients.service';

interface EstimateBidOption {
  id: string;
  label: string;
  kind: 'estimate' | 'bid';
  customerName: string;
  projectName: string;
  customerRefId: string;
  projectId: string;
  bidId: string;
  estimateId: string;
  searchText: string;
}

interface ProjectOption {
  id: string;
  label: string;
  projectName: string;
  customerName: string;
  customerRefId: string;
  projectId: string;
  searchText: string;
}

interface CustomerOption {
  id: string;
  label: string;
  customerName: string;
  customerRefId: string;
  normalizedName: string;
  searchText: string;
}

interface BidRecord extends Bid {
  [key: string]: unknown;
}

@Component({
  selector: 'app-shop-orders-list',
  standalone: true,
  imports: [CommonModule, FormsModule, MatButtonModule, MatChipsModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './orders-list.component.html',
  styleUrl: './orders-list.component.scss'
})
export class OrdersListComponent implements OnDestroy {
  private readonly hostElement = inject(ElementRef<HTMLElement>);
  private readonly destroy$ = new Subject<void>();
  private readonly customerInput$ = new Subject<string>();
  private readonly projectInput$ = new Subject<string>();
  private readonly bidsService = inject(BidService);
  private readonly projectService = inject(ProjectService);
  private readonly clientsService = inject(ClientsService);

  statuses: Array<FabricationOrderStatus | 'All'> = [
    'All',
    'Draft',
    'Submitted',
    'Pending Approval',
    'Approved',
    'Production',
    'In Production',
    'Completed',
    'Cancelled'
  ];

  sourceOptions: Array<{ id: ShopOrderSource; label: string }> = [
    { id: 'project', label: 'From Project' },
    { id: 'fabricationOnly', label: 'Fabrication Only' },
    { id: 'estimate', label: 'From Estimate / Bid' }
  ];

  estimateBidOptions: EstimateBidOption[] = [];
  projectOptions: ProjectOption[] = [];
  customerOptions: CustomerOption[] = [];
  visibleCustomerOptions: CustomerOption[] = [];
  visibleProjectOptions: Array<EstimateBidOption | ProjectOption> = [];
  isCustomerDropdownOpen = false;
  isProjectDropdownOpen = false;
  customerActiveIndex = -1;
  projectActiveIndex = -1;

  customersError = '';
  projectsError = '';
  estimatesError = '';
  loadingCustomers = true;
  loadingProjects = true;
  loadingBids = true;
  private hasLoadedProjects = false;
  private hasLoadedBids = false;

  private bids: BidRecord[] = [];
  private projects: Project[] = [];
  private clients: ClientItem[] = [];

  orders: FabricationOrder[] = [];
  filteredOrders: FabricationOrder[] = [];
  selectedStatus: FabricationOrderStatus | 'All' = 'All';
  selectedSourceFilter: ShopOrderSource | 'All' = 'All';
  query = '';
  isLoading = true;
  error = '';
  localModeWarning = '';
  showNewOrderPanel = false;
  isCreating = false;
  createError = '';

  selectedSource: ShopOrderSource = 'fabricationOnly';
  selectedCustomerRefId = '';
  selectedCustomerNormalized = '';
  selectedProjectId = '';
  selectedEstimateBidId = '';
  projectName = '';
  customerName = '';
  customerInput = '';
  projectInput = '';
  requestedBy = '';
  dateRequired = '';

  constructor(
    private readonly orderStore: OrderStoreService,
    private readonly route: ActivatedRoute,
    private readonly router: Router
  ) {
    this.showNewOrderPanel = this.router.url.includes('/dashboard/shop/orders/new');

    combineLatest([this.orderStore.list(), this.route.queryParamMap]).pipe(
      map(([orders, params]) => {
        const status = params.get('status') as FabricationOrderStatus | null;
        if (status && this.statuses.includes(status)) this.selectedStatus = status;
        return orders;
      }),
      takeUntil(this.destroy$)
    ).subscribe({
      next: orders => {
        this.orders = orders;
        this.applyFilters();
        this.isLoading = false;
      },
      error: err => {
        console.error('[SHOP] Orders list failed', err);
        this.error = this.firestoreErrorMessage(err);
        this.isLoading = false;
      }
    });

    this.orderStore.localModeMessage$.pipe(takeUntil(this.destroy$)).subscribe(message => {
      this.localModeWarning = message;
    });

    this.customerInput$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      takeUntil(this.destroy$)
    ).subscribe(query => {
      this.filterCustomerOptions(query);
    });

    this.projectInput$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      takeUntil(this.destroy$)
    ).subscribe(query => {
      this.filterProjectOptions(query);
    });

    fromEvent<MouseEvent>(document, 'click').pipe(takeUntil(this.destroy$)).subscribe(event => {
      if (!this.hostElement.nativeElement.contains(event.target as Node)) {
        this.closeAutocompleteMenus();
      }
    });

    this.bindSourceData();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private bindSourceData(): void {
    this.loadingBids = false;
    this.loadingProjects = false;

    this.clientsService.clients$().pipe(takeUntil(this.destroy$)).subscribe({
      next: clients => {
        this.clients = (clients || []).filter(client => client?.isActive !== false);
        this.loadingCustomers = false;
        this.customersError = '';
        this.refreshAutocompleteState();
      },
      error: error => {
        console.error('[SHOP] Could not load customers for order autocomplete', error);
        this.loadingCustomers = false;
        this.customersError = 'Customers could not be loaded.';
      }
    });

    this.ensureSourceDataLoaded();
  }

  applyFilters(): void {
    const term = this.query.trim().toLowerCase();
    this.filteredOrders = this.orders.filter(order => {
      const statusMatch = this.selectedStatus === 'All' || order.status === this.selectedStatus;
      const sourceMatch = this.selectedSourceFilter === 'All' || order.source === this.selectedSourceFilter;
      const text = [
        order.orderNumber,
        this.sourceLabel(order),
        order.projectName,
        order.customerName,
        order.requestedBy,
        order.status
      ].join(' ').toLowerCase();
      return statusMatch && sourceMatch && (!term || text.includes(term));
    });
  }

  openNewOrder(): void {
    this.resetNewOrderForm();
    this.showNewOrderPanel = true;
    this.router.navigate(['/dashboard/shop/orders/new']);
  }

  cancelNewOrder(): void {
    this.showNewOrderPanel = false;
    this.createError = '';
    this.router.navigate(['/dashboard/shop/orders']);
  }

  onSourceChange(): void {
    this.clearSourceDependentState();
    this.ensureSourceDataLoaded();
    this.refreshAutocompleteState();
  }

  onCustomerInputChange(value: string): void {
    this.customerInput = value;
    this.customerName = value;
    if (!this.sameText(value, this.customerName) || !this.sameText(value, this.getSelectedCustomerLabel())) {
      this.selectedCustomerRefId = '';
      this.selectedCustomerNormalized = '';
      this.clearLinkedSelection();
    }
    this.customerInput$.next(value);
    this.isCustomerDropdownOpen = true;
  }

  onProjectInputChange(value: string): void {
    this.projectInput = value;
    this.projectName = value;
    if (this.selectedSource === 'estimate') {
      this.selectedEstimateBidId = '';
    }
    if (this.selectedSource === 'project') {
      this.selectedProjectId = '';
    }
    this.projectInput$.next(value);
    if (this.selectedSource !== 'fabricationOnly') {
      this.isProjectDropdownOpen = true;
    }
  }

  onCustomerFocus(): void {
    this.refreshCustomerOptions();
    this.filterCustomerOptions(this.customerInput);
    this.isCustomerDropdownOpen = true;
  }

  onProjectFocus(): void {
    if (this.isProjectDisabled) {
      return;
    }

    if (this.selectedSource === 'fabricationOnly') {
      return;
    }

    this.refreshProjectOptions();
    this.filterProjectOptions(this.projectInput);
    this.isProjectDropdownOpen = true;
  }

  selectCustomer(option: CustomerOption): void {
    const customerChanged = option.customerRefId !== this.selectedCustomerRefId;
    this.selectedCustomerRefId = option.customerRefId;
    this.selectedCustomerNormalized = option.normalizedName;
    this.customerName = option.customerName;
    this.customerInput = option.customerName;
    this.isCustomerDropdownOpen = false;
    this.customerActiveIndex = -1;

    if (customerChanged) {
      this.clearLinkedSelection();
    }

    this.refreshProjectOptions();
  }

  selectProject(option: EstimateBidOption | ProjectOption): void {
    if (this.selectedSource === 'estimate') {
      const estimateOption = option as EstimateBidOption;
      this.selectedEstimateBidId = estimateOption.id;
      this.selectedProjectId = '';
      this.projectName = estimateOption.projectName;
      this.projectInput = estimateOption.projectName;
      this.customerName = estimateOption.customerName;
      this.customerInput = estimateOption.customerName;
      this.selectedCustomerRefId = estimateOption.customerRefId;
      this.selectedCustomerNormalized = this.normalizeText(estimateOption.customerName);
    } else {
      const projectOption = option as ProjectOption;
      this.selectedProjectId = projectOption.id;
      this.selectedEstimateBidId = '';
      this.projectName = projectOption.projectName;
      this.projectInput = projectOption.projectName;
      this.customerName = projectOption.customerName;
      this.customerInput = projectOption.customerName;
      this.selectedCustomerRefId = projectOption.customerRefId;
      this.selectedCustomerNormalized = this.normalizeText(projectOption.customerName);
    }

    this.isProjectDropdownOpen = false;
    this.projectActiveIndex = -1;
  }

  onCustomerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.isCustomerDropdownOpen = false;
      this.customerActiveIndex = -1;
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.isCustomerDropdownOpen = true;
      this.moveCustomerActive(1);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.isCustomerDropdownOpen = true;
      this.moveCustomerActive(-1);
      return;
    }

    if (event.key === 'Enter' && this.isCustomerDropdownOpen && this.customerActiveIndex >= 0) {
      event.preventDefault();
      const active = this.visibleCustomerOptions[this.customerActiveIndex];
      if (active) {
        this.selectCustomer(active);
      }
    }
  }

  onProjectKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.isProjectDropdownOpen = false;
      this.projectActiveIndex = -1;
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.isProjectDropdownOpen = true;
      this.moveProjectActive(1);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.isProjectDropdownOpen = true;
      this.moveProjectActive(-1);
      return;
    }

    if (event.key === 'Enter' && this.isProjectDropdownOpen && this.projectActiveIndex >= 0) {
      event.preventDefault();
      const active = this.visibleProjectOptions[this.projectActiveIndex];
      if (active) {
        this.selectProject(active);
      }
    }
  }

  private moveCustomerActive(step: number): void {
    if (!this.visibleCustomerOptions.length) {
      this.customerActiveIndex = -1;
      return;
    }

    if (this.customerActiveIndex < 0) {
      this.customerActiveIndex = step > 0 ? 0 : this.visibleCustomerOptions.length - 1;
      return;
    }

    const next = this.customerActiveIndex + step;
    if (next < 0) {
      this.customerActiveIndex = this.visibleCustomerOptions.length - 1;
      return;
    }
    if (next >= this.visibleCustomerOptions.length) {
      this.customerActiveIndex = 0;
      return;
    }
    this.customerActiveIndex = next;
  }

  private moveProjectActive(step: number): void {
    if (!this.visibleProjectOptions.length) {
      this.projectActiveIndex = -1;
      return;
    }

    if (this.projectActiveIndex < 0) {
      this.projectActiveIndex = step > 0 ? 0 : this.visibleProjectOptions.length - 1;
      return;
    }

    const next = this.projectActiveIndex + step;
    if (next < 0) {
      this.projectActiveIndex = this.visibleProjectOptions.length - 1;
      return;
    }
    if (next >= this.visibleProjectOptions.length) {
      this.projectActiveIndex = 0;
      return;
    }
    this.projectActiveIndex = next;
  }

  get isProjectDisabled(): boolean {
    if (this.selectedSource === 'fabricationOnly') {
      return false;
    }
    return !this.selectedCustomerRefId;
  }

  get projectPlaceholder(): string {
    if (this.selectedSource === 'fabricationOnly') {
      return 'Project or job reference (optional)';
    }
    if (!this.selectedCustomerRefId) {
      return 'Select a customer first';
    }
    return this.selectedSource === 'estimate'
      ? 'Search by project, bid # or estimate #'
      : 'Search project name, PO or address';
  }

  get isAutocompleteLoading(): boolean {
    if (this.selectedSource === 'estimate') {
      return this.loadingBids || this.loadingCustomers;
    }
    if (this.selectedSource === 'project') {
      return this.loadingProjects || this.loadingCustomers;
    }
    return this.loadingCustomers;
  }

  get canCreateOrder(): boolean {
    if (this.isCreating || this.isAutocompleteLoading) {
      return false;
    }
    if (!this.selectedCustomerRefId) {
      return false;
    }
    if (!this.requestedBy.trim() || !this.dateRequired) {
      return false;
    }
    if (this.selectedSource === 'estimate') {
      return !!this.findSelectedEstimateOption();
    }
    if (this.selectedSource === 'project') {
      return !!this.findSelectedProjectOption();
    }
    return true;
  }

  get showNoCustomersFound(): boolean {
    return this.isCustomerDropdownOpen && !this.isAutocompleteLoading && !this.customersError && this.visibleCustomerOptions.length === 0;
  }

  get showNoProjectsFound(): boolean {
    return this.isProjectDropdownOpen && !this.isAutocompleteLoading && !this.projectsError && !this.estimatesError && this.visibleProjectOptions.length === 0;
  }

  get noProjectsMessage(): string {
    if (!this.selectedCustomerRefId) {
      return 'Select a customer first';
    }
    return this.selectedSource === 'estimate'
      ? 'No projects found for this customer'
      : 'No projects found for this customer';
  }

  async createOrder(): Promise<void> {
    const validationError = this.getValidationError();
    if (validationError) {
      this.createError = validationError;
      return;
    }

    this.isCreating = true;
    this.createError = '';

    try {
      const order = this.orderStore.newOrder();
      order.source = this.selectedSource;
      order.projectId = null;
      order.estimateId = null;
      order.bidId = null;

      if (this.selectedSource === 'project') {
        const selectedProject = this.findSelectedProjectOption();
        if (!selectedProject) {
          this.createError = 'Project is required for this source.';
          return;
        }
        order.orderType = 'Internal Project';
        order.projectId = selectedProject.projectId || null;
        order.projectName = selectedProject.projectName;
        order.customerName = selectedProject.customerName;
      } else if (this.selectedSource === 'estimate') {
        const selectedEstimateBid = this.findSelectedEstimateOption();
        if (!selectedEstimateBid) {
          this.createError = 'Estimate / Bid selection is required for this source.';
          return;
        }
        order.orderType = 'From Bid';
        order.projectId = selectedEstimateBid.projectId || null;
        order.projectName = selectedEstimateBid.projectName;
        order.customerName = selectedEstimateBid.customerName;
        order.bidId = selectedEstimateBid.bidId || null;
        order.estimateId = selectedEstimateBid.estimateId || null;
      } else {
        order.orderType = 'Fabrication Only';
        order.projectName = this.projectName.trim();
        order.customerName = this.customerName.trim();
      }

      order.customerId = this.selectedCustomerRefId;
      order.requestedBy = this.requestedBy.trim();
      order.dateRequired = this.dateRequired;

      await this.orderStore.saveDraft(order);
      this.showNewOrderPanel = false;
      await this.router.navigate(['/dashboard/shop/orders', order.id, 'builder']);
    } catch (err) {
      console.error('[SHOP] Create order failed', err);
      this.createError = this.firestoreErrorMessage(err);
    } finally {
      this.isCreating = false;
    }
  }

  openBuilder(order: FabricationOrder): void {
    this.router.navigate(['/dashboard/shop/orders', order.id, 'builder']);
  }

  editOrder(order: FabricationOrder): void {
    this.openBuilder(order);
  }

  async archiveOrder(order: FabricationOrder): Promise<void> {
    const confirmed = confirm(`Archive fabrication order ${order.orderNumber}?`);
    if (!confirmed) return;

    await this.orderStore.updateStatus(order, 'Cancelled');
  }

  statusClass(status: FabricationOrderStatus): string {
    return status.toLowerCase().replace(/\s+/g, '-');
  }

  sourceLabel(order: FabricationOrder): string {
    if (order.source === 'project') return 'From Project';
    if (order.source === 'estimate') return 'From Estimate / Bid';
    return 'Fabrication Only';
  }

  private resetNewOrderForm(): void {
    this.selectedSource = 'fabricationOnly';
    this.selectedCustomerRefId = '';
    this.selectedCustomerNormalized = '';
    this.selectedProjectId = '';
    this.selectedEstimateBidId = '';
    this.projectName = '';
    this.customerName = '';
    this.customerInput = '';
    this.projectInput = '';
    this.requestedBy = '';
    this.dateRequired = '';
    this.createError = '';
    this.closeAutocompleteMenus();
    this.refreshAutocompleteState();
  }

  formatDate(value?: string): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString();
  }

  private firestoreErrorMessage(error: unknown): string {
    const rawCode = typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
    const code = rawCode.includes('/') ? rawCode.split('/').pop() ?? '' : rawCode;

    if (code === 'permission-denied') {
      return 'Your account does not have permission to access fabrication orders.';
    }
    if (code === 'unauthenticated') {
      return 'Your session is not authenticated. Sign in again.';
    }
    if (code === 'unavailable') {
      return 'Firestore is temporarily unavailable. Local draft mode is active.';
    }
    return 'Fabrication orders could not be synchronized with Firestore.';
  }

  private clearSourceDependentState(): void {
    this.selectedCustomerRefId = '';
    this.selectedCustomerNormalized = '';
    this.selectedProjectId = '';
    this.selectedEstimateBidId = '';
    this.projectName = '';
    this.customerName = '';
    this.customerInput = '';
    this.projectInput = '';
    this.createError = '';
    this.closeAutocompleteMenus();
    this.visibleCustomerOptions = [];
    this.visibleProjectOptions = [];
  }

  private clearLinkedSelection(): void {
    this.projectName = '';
    this.projectInput = '';
    this.selectedProjectId = '';
    this.selectedEstimateBidId = '';
  }

  private refreshAutocompleteState(): void {
    this.ensureSourceDataLoaded();
    this.refreshCustomerOptions();
    this.filterCustomerOptions(this.customerInput);
    this.refreshProjectOptions();
    this.filterProjectOptions(this.projectInput);
  }

  private ensureSourceDataLoaded(): void {
    if (this.selectedSource === 'estimate' && !this.hasLoadedBids) {
      this.hasLoadedBids = true;
      this.loadingBids = true;
      this.bidsService.bids$().pipe(takeUntil(this.destroy$)).subscribe({
        next: bids => {
          this.bids = (bids || []) as BidRecord[];
          this.loadingBids = false;
          this.estimatesError = '';
          this.refreshAutocompleteState();
        },
        error: error => {
          console.error('[SHOP] Could not load bids for order autocomplete', error);
          this.loadingBids = false;
          this.estimatesError = 'Estimates and bids could not be loaded.';
        }
      });
    }

    if (this.selectedSource === 'project' && !this.hasLoadedProjects) {
      this.hasLoadedProjects = true;
      this.loadingProjects = true;
      this.projectService.listProjects().pipe(takeUntil(this.destroy$)).subscribe({
        next: projects => {
          this.projects = projects || [];
          this.loadingProjects = false;
          this.projectsError = '';
          this.refreshAutocompleteState();
        },
        error: error => {
          console.error('[SHOP] Could not load projects for order autocomplete', error);
          this.loadingProjects = false;
          this.projectsError = 'Projects could not be loaded for the selected customer.';
        }
      });
    }
  }

  private refreshCustomerOptions(): void {
    if (this.selectedSource === 'estimate') {
      this.customerOptions = this.buildCustomersFromBids();
      return;
    }

    if (this.selectedSource === 'project') {
      this.customerOptions = this.buildCustomersFromProjects();
      return;
    }

    this.customerOptions = this.buildCustomersFromClients();
  }

  private refreshProjectOptions(): void {
    this.projectOptions = [];
    this.estimateBidOptions = [];

    if (!this.selectedCustomerRefId) {
      this.visibleProjectOptions = [];
      return;
    }

    if (this.selectedSource === 'project') {
      this.projectOptions = this.buildProjectsForSelectedCustomer();
      this.visibleProjectOptions = this.projectOptions;
      return;
    }

    if (this.selectedSource === 'estimate') {
      this.estimateBidOptions = this.buildEstimateBidsForSelectedCustomer();
      this.visibleProjectOptions = this.estimateBidOptions;
      return;
    }

    this.visibleProjectOptions = [];
  }

  private filterCustomerOptions(value: string): void {
    const query = this.normalizeText(value);
    this.visibleCustomerOptions = this.customerOptions.filter(option => {
      if (!query) {
        return true;
      }
      return option.searchText.includes(query);
    });
    this.customerActiveIndex = this.visibleCustomerOptions.length ? 0 : -1;
  }

  private filterProjectOptions(value: string): void {
    if (this.selectedSource === 'fabricationOnly') {
      this.visibleProjectOptions = [];
      this.projectActiveIndex = -1;
      return;
    }

    const query = this.normalizeText(value);
    const list = this.selectedSource === 'estimate' ? this.estimateBidOptions : this.projectOptions;
    this.visibleProjectOptions = list.filter(option => {
      if (!query) {
        return true;
      }
      return option.searchText.includes(query);
    });
    this.projectActiveIndex = this.visibleProjectOptions.length ? 0 : -1;
  }

  private buildCustomersFromBids(): CustomerOption[] {
    const dedup = new Map<string, CustomerOption>();
    for (const bid of this.bids) {
      const customerName = this.pickString(
        bid['clientName'],
        bid.client,
        bid['customerName'],
        bid['companyName'],
        ''
      );
      if (!customerName) {
        continue;
      }

      const normalized = this.normalizeText(customerName);
      if (!normalized || dedup.has(normalized)) {
        continue;
      }

      const client = this.findClientByName(customerName);
      const customerRefId = client?.id || `name:${normalized}`;
      const search = this.normalizeText([
        customerName,
        client?.mainContactName,
        client?.mainContactPhone,
        client?.mainContactEmail
      ].filter(Boolean).join(' '));

      dedup.set(normalized, {
        id: `bid-customer:${normalized}`,
        label: customerName,
        customerName,
        customerRefId,
        normalizedName: normalized,
        searchText: search
      });
    }

    return Array.from(dedup.values()).sort((a, b) => a.label.localeCompare(b.label));
  }

  private buildCustomersFromProjects(): CustomerOption[] {
    const dedup = new Map<string, CustomerOption>();
    for (const project of this.projects) {
      const customerName = this.pickString(project.company, '');
      if (!customerName) {
        continue;
      }

      const normalized = this.normalizeText(customerName);
      if (!normalized || dedup.has(normalized)) {
        continue;
      }

      const client = this.findClientByName(customerName);
      const customerRefId = client?.id || `name:${normalized}`;
      const search = this.normalizeText([
        customerName,
        client?.mainContactName,
        client?.mainContactPhone,
        client?.mainContactEmail
      ].filter(Boolean).join(' '));

      dedup.set(normalized, {
        id: `project-customer:${normalized}`,
        label: customerName,
        customerName,
        customerRefId,
        normalizedName: normalized,
        searchText: search
      });
    }

    return Array.from(dedup.values()).sort((a, b) => a.label.localeCompare(b.label));
  }

  private buildCustomersFromClients(): CustomerOption[] {
    const dedup = new Map<string, CustomerOption>();
    for (const client of this.clients) {
      const customerName = this.pickString(client?.name, '');
      if (!customerName) {
        continue;
      }

      const normalized = this.normalizeText(customerName);
      if (!normalized || dedup.has(normalized)) {
        continue;
      }

      const contacts = (client.contacts || [])
        .map(contact => [contact.fullName, contact.phone, contact.email].filter(Boolean).join(' '))
        .join(' ');

      const search = this.normalizeText([
        customerName,
        client.mainContactName,
        client.mainContactPhone,
        client.mainContactEmail,
        contacts
      ].filter(Boolean).join(' '));

      dedup.set(normalized, {
        id: `client-customer:${client.id || normalized}`,
        label: customerName,
        customerName,
        customerRefId: client.id || `name:${normalized}`,
        normalizedName: normalized,
        searchText: search
      });
    }

    return Array.from(dedup.values()).sort((a, b) => a.label.localeCompare(b.label));
  }

  private buildProjectsForSelectedCustomer(): ProjectOption[] {
    if (!this.selectedCustomerNormalized) {
      return [];
    }

    const options: ProjectOption[] = [];
    for (const project of this.projects) {
      const company = this.pickString(project.company, '');
      if (!company) {
        continue;
      }
      if (this.normalizeText(company) !== this.selectedCustomerNormalized) {
        continue;
      }

      const projectId = this.pickString(project.id, '');
      if (!projectId) {
        continue;
      }

      const projectName = this.pickString(project.name, project.projectNumber, 'Untitled project');
      const label = projectName;
      const searchText = this.normalizeText([
        projectName,
        project.projectNumber,
        project.address,
        company
      ].filter(Boolean).join(' '));

      options.push({
        id: projectId,
        label,
        projectName,
        customerName: company,
        customerRefId: this.selectedCustomerRefId,
        projectId,
        searchText
      });
    }

    return options.sort((a, b) => a.label.localeCompare(b.label));
  }

  private buildEstimateBidsForSelectedCustomer(): EstimateBidOption[] {
    if (!this.selectedCustomerNormalized) {
      return [];
    }

    const options: EstimateBidOption[] = [];
    for (const bid of this.bids) {
      const customerName = this.pickString(
        bid['clientName'],
        bid.client,
        bid['customerName'],
        bid['companyName'],
        ''
      );
      if (!customerName || this.normalizeText(customerName) !== this.selectedCustomerNormalized) {
        continue;
      }

      const bidId = this.pickString(bid.id, '');
      if (!bidId) {
        continue;
      }

      const estimateId = this.pickString(bid['estimateId'], bid['estimationId'], '');
      const estimateNumber = this.pickString(bid['estimateNumber'], bid['estimationNumber'], bid['estimateNo'], '');
      const bidNumber = this.pickString(bid.bidNumber, bid['bidNo'], '');
      const projectId = this.pickString(bid.linkedProjectId, bid['projectId'], '');
      const projectName = this.pickString(bid.projectName, bid['title'], 'Untitled project');
      const kind: 'estimate' | 'bid' = estimateId || estimateNumber ? 'estimate' : 'bid';

      const details: string[] = [];
      if (estimateNumber) {
        details.push(`Estimate #${estimateNumber}`);
      }
      if (bidNumber) {
        details.push(`Bid #${bidNumber}`);
      }

      const label = details.length ? `${projectName} (${details.join(' · ')})` : projectName;
      const searchText = this.normalizeText([
        projectName,
        bidNumber,
        estimateNumber,
        customerName
      ].filter(Boolean).join(' '));

      options.push({
        id: bidId,
        label,
        kind,
        customerName,
        projectName,
        customerRefId: this.selectedCustomerRefId,
        projectId,
        bidId,
        estimateId,
        searchText
      });
    }

    return options.sort((a, b) => a.label.localeCompare(b.label));
  }

  private findSelectedProjectOption(): ProjectOption | undefined {
    if (this.selectedSource !== 'project' || !this.selectedProjectId) {
      return undefined;
    }
    return this.projectOptions.find(option => option.id === this.selectedProjectId);
  }

  private findSelectedEstimateOption(): EstimateBidOption | undefined {
    if (this.selectedSource !== 'estimate' || !this.selectedEstimateBidId) {
      return undefined;
    }
    return this.estimateBidOptions.find(option => option.id === this.selectedEstimateBidId);
  }

  private getValidationError(): string {
    if (!this.selectedCustomerRefId) {
      return 'Customer is required.';
    }
    if (!this.requestedBy.trim()) {
      return 'Requested By is required.';
    }
    if (!this.dateRequired) {
      return 'Date Required is required.';
    }

    if (this.selectedSource === 'estimate' && !this.findSelectedEstimateOption()) {
      return 'Estimate / Bid is required for orders from estimate.';
    }
    if (this.selectedSource === 'project' && !this.findSelectedProjectOption()) {
      return 'Project is required for orders from project.';
    }
    return '';
  }

  private closeAutocompleteMenus(): void {
    this.isCustomerDropdownOpen = false;
    this.isProjectDropdownOpen = false;
    this.customerActiveIndex = -1;
    this.projectActiveIndex = -1;
  }

  private getSelectedCustomerLabel(): string {
    const selected = this.customerOptions.find(option => option.customerRefId === this.selectedCustomerRefId);
    return selected?.customerName || '';
  }

  private findClientByName(name: string): ClientItem | undefined {
    const normalizedName = this.normalizeText(name);
    return this.clients.find(client => this.normalizeText(client.name) === normalizedName);
  }

  private normalizeText(value: unknown): string {
    return String(value ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private pickString(...values: unknown[]): string {
    for (const value of values) {
      const candidate = String(value ?? '').trim();
      if (candidate) {
        return candidate;
      }
    }
    return '';
  }

  private sameText(a: string, b: string): boolean {
    return this.normalizeText(a) === this.normalizeText(b);
  }
}
