import { CommonModule } from '@angular/common';
import { Component, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, combineLatest, map, takeUntil } from 'rxjs';
import { FabricationOrder, FabricationOrderStatus, ShopOrderSource } from '../../models/shop.models';
import { OrderStoreService } from '../../services/order-store.service';

interface ProjectSeedOption {
  id: string;
  projectName: string;
  customerName: string;
  requestedBy: string;
  dateRequired: string;
}

interface EstimateBidOption {
  id: string;
  label: string;
  kind: 'estimate' | 'bid';
}

@Component({
  selector: 'app-shop-orders-list',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './orders-list.component.html',
  styleUrl: './orders-list.component.scss'
})
export class OrdersListComponent implements OnDestroy {
  private readonly destroy$ = new Subject<void>();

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

  estimateBidOptions: EstimateBidOption[] = [
    { id: 'EST-PLACEHOLDER-001', label: 'Estimate Placeholder A', kind: 'estimate' },
    { id: 'BID-PLACEHOLDER-001', label: 'Bid Placeholder A', kind: 'bid' }
  ];

  projectOptions: ProjectSeedOption[] = [
    {
      id: 'placeholder-project-001',
      projectName: 'Project Placeholder A',
      customerName: 'Customer Placeholder',
      requestedBy: 'Project Contact',
      dateRequired: ''
    },
    {
      id: 'placeholder-project-002',
      projectName: 'Project Placeholder B',
      customerName: 'Customer Placeholder',
      requestedBy: 'Project Contact',
      dateRequired: ''
    }
  ];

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
  selectedProjectId = '';
  selectedEstimateBidId = '';
  projectName = '';
  customerName = '';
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
        this.error = 'Could not load fabrication orders. Check Firestore permissions or connection.';
        this.isLoading = false;
      }
    });

    this.orderStore.localMode$.pipe(takeUntil(this.destroy$)).subscribe(isLocalMode => {
      this.localModeWarning = isLocalMode ? 'Local draft mode: Firestore is not available.' : '';
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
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
    this.createError = '';
    if (this.selectedSource !== 'project') {
      this.selectedProjectId = '';
    }
    if (this.selectedSource !== 'estimate') {
      this.selectedEstimateBidId = '';
    }
  }

  onProjectChange(): void {
    const selected = this.projectOptions.find(project => project.id === this.selectedProjectId);
    if (!selected) {
      return;
    }

    this.projectName = selected.projectName;
    this.customerName = selected.customerName;
    this.requestedBy = selected.requestedBy;
    this.dateRequired = selected.dateRequired;
  }

  async createOrder(): Promise<void> {
    if (this.selectedSource === 'project' && !this.selectedProjectId) {
      this.createError = 'Select a project before creating the order.';
      return;
    }

    this.isCreating = true;
    this.createError = '';

    try {
      const order = this.orderStore.newOrder();
      order.source = this.selectedSource;
      order.projectId = this.selectedSource === 'project' ? this.selectedProjectId : null;
      order.estimateId = null;
      order.bidId = null;
      order.orderType = this.selectedSource === 'project'
        ? 'Internal Project'
        : (this.selectedSource === 'fabricationOnly' ? 'Fabrication Only' : 'From Bid');

      if (this.selectedSource === 'estimate' && this.selectedEstimateBidId) {
        const selectedEstimateBid = this.estimateBidOptions.find(option => option.id === this.selectedEstimateBidId);
        if (selectedEstimateBid?.kind === 'estimate') {
          order.estimateId = selectedEstimateBid.id;
        }
        if (selectedEstimateBid?.kind === 'bid') {
          order.bidId = selectedEstimateBid.id;
        }
      }

      order.projectName = this.projectName.trim();
      order.customerName = this.customerName.trim();
      order.requestedBy = this.requestedBy.trim();
      order.dateRequired = this.dateRequired;

      await this.orderStore.saveDraft(order);
      this.showNewOrderPanel = false;
      await this.router.navigate(['/dashboard/shop/orders', order.id, 'builder']);
    } catch (err) {
      console.error('[SHOP] Create order failed', err);
      this.createError = 'Could not create order. Check Firestore permissions or connection.';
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
    this.selectedProjectId = '';
    this.selectedEstimateBidId = '';
    this.projectName = '';
    this.customerName = '';
    this.requestedBy = '';
    this.dateRequired = '';
    this.createError = '';
  }

  formatDate(value?: string): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString();
  }
}
