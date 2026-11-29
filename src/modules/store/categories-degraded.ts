import 'server-only';
import {cache} from 'react';
import {unstable_rethrow} from 'next/navigation';
import type {StoreCategory} from './category-tree';
import {getStoreCategories} from './categories';
import {degradedRead} from './degraded-read';

// Kept apart from categories.ts: next/navigation does not load outside the Next bundler, and CLI scripts reach categories.ts.
/** For the header, footer and home page, which render without categories rather than fail (#1487). */
export const getStoreCategoriesOrEmpty=cache(()=>degradedRead<StoreCategory[]>('store categories',getStoreCategories,[],unstable_rethrow));
