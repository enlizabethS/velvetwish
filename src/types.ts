export type Theme = 'velvet' | 'champagne' | 'midnight' | 'sage';
export type Priority = 'dream' | 'love' | 'nice';
export type Visibility = 'marked' | 'hidden';

export interface User {
  id: number;
  email: string;
  displayName: string;
}

export interface WishlistSummary {
  id: number;
  slug: string;
  celebrantName: string;
  title: string;
  eventDate: string | null;
  theme: Theme;
  published: boolean;
  surpriseMode: boolean;
  giftsCount: number;
  reservedCount: number;
}

export interface Gift {
  id: number;
  title: string;
  description: string;
  imageUrl: string;
  shopUrl: string;
  priceText: string;
  priority: Priority;
  reserved: boolean | null;
  guestName?: string | null;
  guestEmail?: string | null;
  guestTelegramUsername?: string | null;
  telegramConfirmed?: boolean | null;
  telegramMessageSent?: boolean | null;
}

export interface Wishlist {
  id: number;
  slug: string;
  celebrantName: string;
  title: string;
  intro: string;
  eventDate: string | null;
  theme: Theme;
  reservationVisibility: Visibility;
  surpriseMode: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TelegramWishlistStatus {
  enabled: boolean;
  confirmedCount: number;
  messageSentCount: number;
  pendingCount: number;
}

export interface WishlistDetail {
  wishlist: Wishlist;
  reservedCount: number;
  telegram: TelegramWishlistStatus;
  gifts: Gift[];
}

export interface PublicWishlist {
  slug: string;
  celebrantName: string;
  title: string;
  intro: string;
  eventDate: string | null;
  theme: Theme;
  reservationVisibility: Visibility;
  telegramEnabled?: boolean;
}
