import {
  ArrowRight,
  Bookmark,
  Check,
  MessageCircle,
  Scale,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { AccountDrawer } from './components/AccountDrawer';
import { CompareModal } from './components/CompareModal';
import { LoanCalculator } from './components/LoanCalculator';
import { Navbar } from './components/Navbar';
import { SellCarModal } from './components/SellCarModal';
import { VehicleDetailModal } from './components/VehicleDetailModal';
import { VehicleImage } from './components/VehicleImage';
import { SHOWROOM_INVENTORY } from './data/showroomInventory';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  calculateMonthlyInstallment,
  formatMileage,
  formatMYR,
  formatWhatsAppUrl,
  getVehicleStatusLabel,
} from './lib/formatters';
import {
  BodyType,
  BuyerSellerInquiry,
  SavedVehicleRecord,
  SellerType,
  TransmissionType,
  VehicleListing,
} from './types/car';

type SortOption = 'newest' | 'price_asc' | 'price_desc' | 'mileage_asc';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [communityVehicles, setCommunityVehicles] = useState<VehicleListing[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [buyerInquiries, setBuyerInquiries] = useState<BuyerSellerInquiry[]>([]);
  const [sellerInquiries, setSellerInquiries] = useState<BuyerSellerInquiry[]>([]);
  const [savedRecords, setSavedRecords] = useState<SavedVehicleRecord[]>([]);

  // Filter & Sort State
  const [searchQuery, setSearchQuery] = useState('');
  const [bodyFilter, setBodyFilter] = useState<'Semua' | BodyType>('Semua');
  const [sellerTypeFilter, setSellerTypeFilter] = useState<'Semua' | SellerType>('Semua');
  const [transmissionFilter, setTransmissionFilter] = useState<
    'Semua' | TransmissionType
  >('Semua');
  const [maxPriceFilter, setMaxPriceFilter] = useState<number>(300000);
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // Interactive Modals / Drawers State
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleListing | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [isSellModalOpen, setIsSellModalOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [calculatorVehicleId, setCalculatorVehicleId] = useState<string | null>(
    SHOWROOM_INVENTORY[0].id,
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadPublicVehicles = useCallback(async () => {
    setVehiclesLoading(true);
    const path = 'vehicles';
    try {
      const q = query(
        collection(db, path),
        where('isPublic', '==', true),
        limit(50),
      );
      const snap = await getDocs(q);
      const loaded: VehicleListing[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          brand: String(data.brand || ''),
          model: String(data.model || ''),
          year: Number(data.year || 2022),
          price: Number(data.price || 50000),
          mileage: Number(data.mileage || 0),
          transmission: data.transmission || 'Automatik',
          fuelType: data.fuelType || 'Petrol',
          bodyType: data.bodyType || 'Sedan',
          color: String(data.color || 'Putih'),
          location: String(data.location || 'Lembah Klang'),
          engineCapacity: String(data.engineCapacity || '1.5L'),
          ownersCount: Number(data.ownersCount || 1),
          inspectionScore: Number(data.inspectionScore || 90),
          warrantyMonths: Number(data.warrantyMonths || 0),
          status: data.status || 'available',
          isPublic: Boolean(data.isPublic),
          imageUrl: String(data.imageUrl || ''),
          highlights: Array.isArray(data.highlights) ? data.highlights : [],
          description: String(data.description || ''),
          sellerId: String(data.sellerId || ''),
          sellerName: String(data.sellerName || 'Pemilik'),
          sellerType: data.sellerType || 'Pemilik Persendirian',
          sellerPhone: String(data.sellerPhone || ''),
          createdAtMs:
            data.createdAt && typeof data.createdAt.toMillis === 'function'
              ? data.createdAt.toMillis()
              : Date.now(),
        };
      });
      setCommunityVehicles(loaded);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('Missing or insufficient permissions')
      ) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
      console.error('Ralat memuatkan senarai kenderaan:', error);
    } finally {
      setVehiclesLoading(false);
    }
  }, []);

  const loadUserRecords = useCallback(async () => {
    if (!authReady || !user) {
      setBuyerInquiries([]);
      setSellerInquiries([]);
      setSavedRecords([]);
      return;
    }

    const uid = user.uid;
    const mapInquiries = (docs: Awaited<ReturnType<typeof getDocs>>['docs']): BuyerSellerInquiry[] => {
      const items = docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const createdAt = data.createdAt as { toMillis?: () => number } | undefined;
        return {
          id: d.id,
          vehicleId: String(data.vehicleId || ''),
          vehicleTitle: String(data.vehicleTitle || ''),
          vehiclePrice: Number(data.vehiclePrice || 0),
          offerPrice: Number(data.offerPrice || 0),
          buyerId: String(data.buyerId || ''),
          sellerId: String(data.sellerId || ''),
          sellerName: String(data.sellerName || ''),
          buyerName: String(data.buyerName || ''),
          buyerPhone: String(data.buyerPhone || ''),
          preferredDate: String(data.preferredDate || ''),
          inquiryType: (data.inquiryType as BuyerSellerInquiry['inquiryType']) || 'viewing',
          message: String(data.message || ''),
          sellerReply: String(data.sellerReply || ''),
          status: (data.status as BuyerSellerInquiry['status']) || 'pending',
          createdAtMs:
            createdAt && typeof createdAt.toMillis === 'function'
              ? createdAt.toMillis()
              : Date.now(),
        };
      });
      items.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      return items;
    };

    try {
      const buyerQ = query(
        collection(db, 'inquiries'),
        where('buyerId', '==', uid),
        limit(30),
      );
      const buyerSnap = await getDocs(buyerQ);
      setBuyerInquiries(mapInquiries(buyerSnap.docs));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'inquiries');
    }

    try {
      const sellerQ = query(
        collection(db, 'inquiries'),
        where('sellerId', '==', uid),
        limit(30),
      );
      const sellerSnap = await getDocs(sellerQ);
      setSellerInquiries(mapInquiries(sellerSnap.docs));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'inquiries');
    }

    try {
      const savedQ = query(
        collection(db, 'saved_vehicles'),
        where('userId', '==', uid),
        limit(50),
      );
      const savedSnap = await getDocs(savedQ);
      setSavedRecords(
        savedSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            vehicleId: String(data.vehicleId || ''),
            userId: String(data.userId || ''),
          };
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'saved_vehicles');
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadPublicVehicles();
  }, [loadPublicVehicles]);

  useEffect(() => {
    void loadUserRecords();
  }, [loadUserRecords]);

  const allVehicles = useMemo(() => {
    const map = new Map<string, VehicleListing>();
    for (const v of communityVehicles) {
      map.set(v.id, v);
    }
    for (const v of SHOWROOM_INVENTORY) {
      if (!map.has(v.id)) {
        map.set(v.id, v);
      }
    }
    return Array.from(map.values());
  }, [communityVehicles]);

  const filteredVehicles = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const list = allVehicles.filter((car) => {
      if (bodyFilter !== 'Semua' && car.bodyType !== bodyFilter) return false;
      if (sellerTypeFilter !== 'Semua' && car.sellerType !== sellerTypeFilter)
        return false;
      if (transmissionFilter !== 'Semua' && car.transmission !== transmissionFilter)
        return false;
      if (car.price > maxPriceFilter) return false;
      if (term) {
        const hay = `${car.title} ${car.brand} ${car.model} ${car.location} ${car.year} ${car.fuelType} ${car.sellerName}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const sorted = [...list];
    switch (sortBy) {
      case 'price_asc':
        sorted.sort((a, b) => a.price - b.price);
        break;
      case 'price_desc':
        sorted.sort((a, b) => b.price - a.price);
        break;
      case 'mileage_asc':
        sorted.sort((a, b) => a.mileage - b.mileage);
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => b.year - a.year || (b.createdAtMs || 0) - (a.createdAtMs || 0));
        break;
    }
    return sorted;
  }, [
    allVehicles,
    searchQuery,
    bodyFilter,
    sellerTypeFilter,
    transmissionFilter,
    maxPriceFilter,
    sortBy,
  ]);

  const comparedVehicles = useMemo(
    () =>
      compareIds
        .map((id) => allVehicles.find((v) => v.id === id))
        .filter((v): v is VehicleListing => Boolean(v)),
    [compareIds, allVehicles],
  );

  const savedIdSet = useMemo(
    () => new Set(savedRecords.map((r) => r.vehicleId)),
    [savedRecords],
  );

  async function handleSignIn(): Promise<User | null> {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      showToast(`Selamat datang, ${cred.user.displayName || 'Pengguna'}.`);
      return cred.user;
    } catch {
      showToast('Log masuk dibatalkan atau tergendala.');
      return null;
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    showToast('Anda telah log keluar.');
  }

  async function handleToggleSave(vehicleId: string) {
    let activeUser = user;
    if (!activeUser) {
      activeUser = await handleSignIn();
      if (!activeUser) return;
    }
    const savedDocId = `${activeUser.uid}_${vehicleId}`;
    const existingRecord = savedRecords.find((r) => r.vehicleId === vehicleId);
    const path = `saved_vehicles/${savedDocId}`;

    try {
      if (existingRecord) {
        await deleteDoc(doc(db, 'saved_vehicles', existingRecord.id));
        setSavedRecords((prev) => prev.filter((r) => r.vehicleId !== vehicleId));
        showToast('Kereta dibuang daripada senarai simpanan.');
      } else {
        await setDoc(doc(db, 'saved_vehicles', savedDocId), {
          vehicleId,
          userId: activeUser.uid,
          createdAt: serverTimestamp(),
        });
        setSavedRecords((prev) => [
          ...prev,
          { id: savedDocId, vehicleId, userId: activeUser!.uid },
        ]);
        showToast('Kereta disimpan ke Akaun & Mesej.');
      }
    } catch (error) {
      handleFirestoreError(
        error,
        existingRecord ? OperationType.DELETE : OperationType.CREATE,
        path,
      );
    }
  }

  function handleToggleCompare(vehicleId: string) {
    setCompareIds((prev) => {
      if (prev.includes(vehicleId)) {
        return prev.filter((id) => id !== vehicleId);
      }
      if (prev.length >= 3) {
        showToast('Maksimum 3 buah kereta boleh dibandingkan serentak.');
        return prev;
      }
      return [...prev, vehicleId];
    });
  }

  function handleOpenLoanCalculator(vehicleId: string) {
    setCalculatorVehicleId(vehicleId);
    const el = document.getElementById('kalkulator');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function handleResetFilters() {
    setSearchQuery('');
    setBodyFilter('Semua');
    setSellerTypeFilter('Semua');
    setTransmissionFilter('Semua');
    setMaxPriceFilter(300000);
    setSortBy('newest');
  }

  const flagshipCar = allVehicles[0] || SHOWROOM_INVENTORY[0];
  const pendingInboxCount =
    buyerInquiries.filter((i) => i.status === 'replied' || i.status === 'accepted').length +
    sellerInquiries.filter((i) => i.status === 'pending').length;

  return (
    <div id="top" className="min-h-screen bg-[#F7F8FA] text-[#111827] flex flex-col">
      <Navbar
        compareCount={compareIds.length}
        inboxCount={pendingInboxCount}
        userDisplayName={user?.displayName || null}
        onOpenCompare={() => setIsCompareOpen(true)}
        onOpenSellModal={() => setIsSellModalOpen(true)}
        onOpenAccount={() => setIsAccountOpen(true)}
      />

      <main className="flex-1">
        {/* Section 1: P2P Marketplace Hero & Proof Strip */}
        <section className="bg-white border-b border-slate-200/80">
          <div className="max-w-[1200px] mx-auto px-6 py-12 md:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-medium text-[#1E3A8A] tracking-wide">
                  Platform Perantara Jual Beli Terus · 0% Komisen
                </p>
                <h1 className="mt-3 font-display text-[clamp(2.25rem,4vw,3.35rem)] font-bold leading-[1.08] tracking-tight text-slate-900 text-balance">
                  Jual & Beli Kereta Terpakai Terus Dengan Pemilik
                </h1>
                <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                  Karsa Auto menghubungkan pembeli dan penjual secara langsung. Sesiapa sahaja boleh menyenaraikan kereta secara percuma, manakala pembeli boleh WhatsApp, panggil, atau tawar harga terus kepada penjual.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <a
                    href="#inventori"
                    className="min-h-[44px] px-6 py-3 text-sm font-medium text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172D6E] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <span>Cari Kereta ({allVehicles.length})</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setIsSellModalOpen(true)}
                    className="min-h-[44px] px-5 py-3 text-sm font-medium text-slate-800 bg-[#F7F8FA] border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Iklan Kereta Anda
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <button
                  type="button"
                  onClick={() => setSelectedVehicle(flagshipCar)}
                  className="group relative w-full h-full min-h-[260px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 block text-left cursor-pointer"
                >
                  <VehicleImage
                    src={flagshipCar.imageUrl}
                    alt={flagshipCar.title}
                    bodyType={flagshipCar.bodyType}
                    brand={flagshipCar.brand}
                    year={flagshipCar.year}
                    className="w-full h-full lg:h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white">
                    <p className="text-xs text-slate-200">
                      {flagshipCar.sellerName} ({flagshipCar.sellerType}) · {flagshipCar.location}
                    </p>
                    <div className="mt-1 flex items-baseline justify-between gap-4">
                      <p className="font-display text-lg font-semibold">
                        {flagshipCar.year} {flagshipCar.title}
                      </p>
                      <p className="font-mono text-base font-semibold tabular-nums shrink-0">
                        {formatMYR(flagshipCar.price)}
                      </p>
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* 4-column Proof Strip */}
            <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                  0% Komisen
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Tiada caj perantara atau potongan harga jualan
                </p>
              </div>
              <div>
                <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                  Terus ke Penjual
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  WhatsApp, panggil telefon, atau hantar tawaran harga
                </p>
              </div>
              <div>
                <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                  Terbuka Semua
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Pemilik persendirian & pengedar bebas boleh beriklan
                </p>
              </div>
              <div>
                <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                  Kalkulator Bank
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Anggar ansuran bulanan sebelum berunding harga
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Open Marketplace Inventory */}
        <section id="inventori" className="py-16 md:py-20">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <p className="text-xs font-medium text-[#1E3A8A] tracking-wide">
                  Pasaran Terbuka Pembeli & Penjual
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900">
                  Senarai Kereta Terpakai
                </h2>
              </div>
              <p className="text-sm text-slate-600 font-mono tabular-nums">
                Memaparkan {filteredVehicles.length} daripada {allVehicles.length} unit
              </p>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="mt-8 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-4 relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari model, lokasi, atau nama penjual..."
                    aria-label="Cari kereta terpakai"
                    className="w-full min-h-[42px] pl-10 pr-4 py-2 bg-[#F7F8FA] border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  />
                </div>

                <div className="md:col-span-2">
                  <select
                    aria-label="Tapis kategori penjual"
                    value={sellerTypeFilter}
                    onChange={(e) =>
                      setSellerTypeFilter(e.target.value as 'Semua' | SellerType)
                    }
                    className="w-full min-h-[42px] px-3 py-2 bg-[#F7F8FA] border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Semua">Semua Penjual</option>
                    <option value="Pemilik Persendirian">Pemilik Persendirian</option>
                    <option value="Pengedar Bebas">Pengedar Bebas</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <select
                    aria-label="Tapis transmisi"
                    value={transmissionFilter}
                    onChange={(e) =>
                      setTransmissionFilter(
                        e.target.value as 'Semua' | TransmissionType,
                      )
                    }
                    className="w-full min-h-[42px] px-3 py-2 bg-[#F7F8FA] border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Semua">Semua Transmisi</option>
                    <option value="Automatik">Automatik</option>
                    <option value="CVT">CVT</option>
                    <option value="DCT">DCT</option>
                    <option value="Manual">Manual</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <select
                    aria-label="Had harga maksimum"
                    value={maxPriceFilter}
                    onChange={(e) => setMaxPriceFilter(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 bg-[#F7F8FA] border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value={300000}>Semua Harga</option>
                    <option value={80000}>Bawah RM 80k</option>
                    <option value={120000}>Bawah RM 120k</option>
                    <option value={160000}>Bawah RM 160k</option>
                    <option value={220000}>Bawah RM 220k</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <select
                    aria-label="Susun mengikut"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="w-full min-h-[42px] px-3 py-2 bg-[#F7F8FA] border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="newest">Tahun Terbaru</option>
                    <option value="price_asc">Harga Terendah</option>
                    <option value="price_desc">Harga Tertinggi</option>
                    <option value="mileage_asc">Perbatuan Terendah</option>
                  </select>
                </div>
              </div>

              {/* Body Type Segmented Control */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1 p-1 bg-[#EFF2F5] rounded-lg overflow-x-auto">
                  {(['Semua', 'Sedan', 'SUV', 'Hatchback', 'MPV'] as const).map(
                    (body) => (
                      <button
                        key={body}
                        type="button"
                        onClick={() => setBodyFilter(body)}
                        className={`px-3.5 py-1.5 min-h-[34px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          bodyFilter === body
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {body}
                      </button>
                    ),
                  )}
                </div>

                {(searchQuery ||
                  bodyFilter !== 'Semua' ||
                  sellerTypeFilter !== 'Semua' ||
                  transmissionFilter !== 'Semua' ||
                  maxPriceFilter !== 300000) && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-xs font-medium text-[#1E3A8A] hover:underline cursor-pointer"
                  >
                    Set Semula Penapis
                  </button>
                )}
              </div>
            </div>

            {/* Catalog Grid */}
            {vehiclesLoading && allVehicles.length === 0 ? (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-slate-200" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 w-24 bg-slate-200 rounded" />
                      <div className="h-5 w-48 bg-slate-200 rounded" />
                      <div className="h-4 w-32 bg-slate-200 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredVehicles.length === 0 ? (
              <div className="mt-8 bg-white border border-slate-200 rounded-xl p-12 text-center">
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  Tiada kenderaan sepadan dengan penapis anda
                </h3>
                <p className="mt-2 text-sm text-slate-600">
                  Cuba ubah julat harga, jenis badan, atau kata kunci carian anda.
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-6 min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172D6E] cursor-pointer"
                >
                  Papar Semua Kereta
                </button>
              </div>
            ) : (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                {filteredVehicles.map((car) => {
                  const est = calculateMonthlyInstallment(car.price);
                  const st = getVehicleStatusLabel(car.status);
                  const isSaved = savedIdSet.has(car.id);
                  const isCompared = compareIds.includes(car.id);

                  return (
                    <article
                      key={car.id}
                      className="bg-white border border-slate-200/90 rounded-xl overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedVehicle(car)}
                        className="aspect-[4/3] w-full bg-slate-100 overflow-hidden block cursor-pointer"
                      >
                        <VehicleImage
                          src={car.imageUrl}
                          alt={car.title}
                          bodyType={car.bodyType}
                          brand={car.brand}
                          year={car.year}
                          className="w-full h-full object-cover"
                        />
                      </button>

                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500 truncate">
                              {car.sellerType} · {car.year}
                            </span>
                            <span className={`font-medium shrink-0 ${st.textClass}`}>
                              {st.label}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedVehicle(car)}
                            className="mt-1.5 text-left block w-full cursor-pointer group"
                          >
                            <h3 className="font-display text-lg font-semibold text-slate-900 group-hover:text-[#1E3A8A] transition-colors truncate">
                              {car.title}
                            </h3>
                          </button>

                          <div className="mt-2 flex items-baseline justify-between gap-2">
                            <span className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                              {formatMYR(car.price)}
                            </span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {formatMYR(est.monthlyPayment)}/bln
                            </span>
                          </div>

                          <p className="mt-3 text-xs text-slate-600 truncate">
                            {formatMileage(car.mileage)} · {car.transmission} ·{' '}
                            {car.fuelType} · {car.location}
                          </p>
                          <p className="mt-1 text-xs text-slate-500 truncate">
                            Penjual: {car.sellerName}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedVehicle(car)}
                            className="flex-1 min-h-[40px] px-3 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172D6E] transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Hubungi Penjual
                          </button>
                          {car.sellerPhone && (
                            <a
                              href={formatWhatsAppUrl(
                                car.sellerPhone,
                                `Hai ${car.sellerName}, saya berminat dengan ${car.year} ${car.title} (${formatMYR(car.price)}) di Karsa Auto.`,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`WhatsApp ${car.sellerName}`}
                              title="WhatsApp Terus"
                              className="min-w-[40px] min-h-[40px] px-2.5 rounded-lg border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 flex items-center justify-center transition-colors"
                            >
                              <MessageCircle className="w-4 h-4" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleCompare(car.id)}
                            aria-label={`Bandingkan ${car.title}`}
                            title="Bandingkan"
                            className={`min-w-[40px] min-h-[40px] px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center transition-colors cursor-pointer ${
                              isCompared
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <Scale className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleSave(car.id)}
                            aria-label={`Simpan ${car.title}`}
                            title="Simpan"
                            className={`min-w-[40px] min-h-[40px] px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center transition-colors cursor-pointer ${
                              isSaved
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <Bookmark className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Section 3: Interactive Hire Purchase Loan Calculator */}
        <LoanCalculator
          vehicles={allVehicles}
          selectedVehicleId={calculatorVehicleId}
          onSelectVehicleId={setCalculatorVehicleId}
          onBookFromCalculator={(car) => setSelectedVehicle(car)}
        />

        {/* Section 4: How P2P Intermediary Marketplace Works */}
        <section
          id="jaminan"
          className="py-16 md:py-20 bg-white border-t border-slate-200/80"
        >
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6">
              <p className="text-xs font-medium text-[#1E3A8A] tracking-wide">
                Untuk Semua Pembeli & Penjual
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Jual Kereta Anda Terus kepada Pembeli Tanpa Kos Orang Tengah
              </h2>
              <p className="mt-3 text-base text-slate-600 leading-relaxed">
                Karsa Auto hanya bertindak sebagai platform perantara penyenaraian iklan. Pembeli berhubung terus dengan anda melalui WhatsApp, telefon, atau peti masuk mesej untuk berunding harga dan melihat kereta.
              </p>
              <ul className="mt-6 space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                  <span>Terbuka kepada pemilik persendirian dan pengedar kereta bebas.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                  <span>Pembeli dapat menghubungi nombor WhatsApp/telefon anda dengan satu klik.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                  <span>Terima tawaran harga dan balas mesej terus di peti masuk akaun anda.</span>
                </li>
              </ul>
              <div className="mt-8">
                <button
                  type="button"
                  onClick={() => setIsSellModalOpen(true)}
                  className="min-h-[44px] px-6 py-3 text-sm font-medium text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172D6E] transition-colors cursor-pointer"
                >
                  Terbitkan Iklan Kereta Sekarang
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#F7F8FA] border border-slate-200 rounded-xl p-8 space-y-6">
              <div>
                <p className="font-mono text-xs text-slate-500">01. Senaraikan Kereta</p>
                <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                  Isi Maklumat Kereta & Nombor Hubungan
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Tetapkan harga jualan, lokasi pertemuan, dan nombor WhatsApp supaya pembeli boleh terus berhubung dengan anda.
                </p>
              </div>
              <div className="pt-5 border-t border-slate-200">
                <p className="font-mono text-xs text-slate-500">02. Berunding Terus</p>
                <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                  WhatsApp, Panggil, atau Balas Tawaran
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Pembeli boleh menelefon anda secara langsung atau menghantar tawaran harga yang masuk ke tab Mesej Masuk anda.
                </p>
              </div>
              <div className="pt-5 border-t border-slate-200">
                <p className="font-mono text-xs text-slate-500">03. Urusan Bebas & Telus</p>
                <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                  Lihat Kereta, Puspakom & Tukar Nama JPJ
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Setelah harga dipersetujui antara pembeli dan penjual, kemas kini status iklan kepada Ditempah atau Terjual.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-[#F7F8FA] border-t border-slate-200 py-10">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-display text-base font-bold text-slate-900">
              Karsa Auto
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Platform Perantara Jual Beli Kereta Terpakai · Hubungan terus antara pembeli dan penjual di seluruh Malaysia
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
            <a href="#inventori" className="hover:text-slate-900">
              Senarai Kereta
            </a>
            <a href="#kalkulator" className="hover:text-slate-900">
              Kalkulator Pinjaman
            </a>
            <button
              type="button"
              onClick={() => setIsSellModalOpen(true)}
              className="hover:text-slate-900 cursor-pointer"
            >
              Jual Kereta
            </button>
            <button
              type="button"
              onClick={() => setIsAccountOpen(true)}
              className="hover:text-slate-900 cursor-pointer"
            >
              Akaun & Mesej
            </button>
          </div>
        </div>
      </footer>

      {/* Compact Sticky Comparison Bar */}
      {compareIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-40 px-4 pointer-events-none">
          <div className="max-w-xl mx-auto bg-slate-900 text-white rounded-xl px-4 py-3 shadow-lg flex items-center justify-between gap-4 pointer-events-auto">
            <p className="text-xs sm:text-sm font-medium truncate">
              {compareIds.length} daripada 3 kereta dipilih untuk perbandingan
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Kosongkan
              </button>
              <button
                type="button"
                onClick={() => setIsCompareOpen(true)}
                className="px-3.5 py-1.5 text-xs font-medium bg-white text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Bandingkan Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-md"
        >
          {toastMessage}
        </div>
      )}

      {/* Modals & Drawers */}
      <VehicleDetailModal
        vehicle={selectedVehicle}
        user={user}
        isSaved={selectedVehicle ? savedIdSet.has(selectedVehicle.id) : false}
        isCompared={selectedVehicle ? compareIds.includes(selectedVehicle.id) : false}
        onClose={() => setSelectedVehicle(null)}
        onToggleSave={(id) => void handleToggleSave(id)}
        onToggleCompare={handleToggleCompare}
        onOpenLoanCalculator={handleOpenLoanCalculator}
        onSignIn={handleSignIn}
        onInquiryCreated={() => {
          void loadUserRecords();
          showToast('Mesej anda telah dihantar terus kepada penjual.');
        }}
      />

      <CompareModal
        isOpen={isCompareOpen}
        vehicles={comparedVehicles}
        onClose={() => setIsCompareOpen(false)}
        onRemoveVehicle={(id) =>
          setCompareIds((prev) => prev.filter((item) => item !== id))
        }
        onSelectVehicle={(car) => setSelectedVehicle(car)}
      />

      <SellCarModal
        isOpen={isSellModalOpen}
        user={user}
        onClose={() => setIsSellModalOpen(false)}
        onSignIn={handleSignIn}
        onCreated={() => {
          void loadPublicVehicles();
          showToast('Iklan kereta anda berjaya diterbitkan untuk semua pembeli.');
        }}
      />

      <AccountDrawer
        isOpen={isAccountOpen}
        user={user}
        buyerInquiries={buyerInquiries}
        sellerInquiries={sellerInquiries}
        savedRecords={savedRecords}
        allVehicles={allVehicles}
        onClose={() => setIsAccountOpen(false)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSelectVehicle={(car) => setSelectedVehicle(car)}
        onRemoveSaved={(id) => void handleToggleSave(id)}
        onOpenSellModal={() => setIsSellModalOpen(true)}
        onRefreshData={() => {
          void loadPublicVehicles();
          void loadUserRecords();
        }}
      />
    </div>
  );
}
