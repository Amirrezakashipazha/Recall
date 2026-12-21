import { requireOptionalNativeModule } from 'expo';

export interface BazaarPurchase {
  productId: string;
  /** Epoch milliseconds. */
  purchaseTime: number;
  /** `false` once refunded. */
  active: boolean;
}

export interface BazaarBilling {
  /** Subscriptions the signed-in Bazaar user holds now. */
  getSubscriptions(rsaKey: string): Promise<BazaarPurchase[]>;
  /** Product id → the price text set in the Bazaar panel. */
  getPrices(rsaKey: string, productIds: string[]): Promise<Record<string, string>>;
  /** Opens Bazaar's payment screen. Rejects with `E_CANCELED` if the user backs out. */
  subscribe(rsaKey: string, productId: string): Promise<BazaarPurchase>;
}

/** `null` outside an Android build that includes the module, such as Expo Go. */
export default requireOptionalNativeModule<BazaarBilling>('BazaarBilling');
