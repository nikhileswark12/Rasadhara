import type {
  AIComboRecommendation,
  AIDiscoverFilters,
  AIDiscoverResponse,
  AuditLog,
  BatchCratesResponse,
  BatchDetail,
  BatchStatus,
  BatchSummary,
  CampusPod,
  CrateCompartment,
  CrateSlot,
  CrateType,
  DietaryTag,
  MCPStatusResponse,
  MCPTraceEntry,
  OpsOverviewResponse,
  PickupToken,
  PickupTrackingResponse,
  PickupVerifyResponse,
  PodOrder,
  RestaurantMenuItem,
  RestaurantMenuResponse,
  RewardsToggleResponse,
} from "./types";

interface DemoRestaurant {
  restaurant_id: string;
  restaurant_name: string;
  restaurant_area: string;
  distance_km: number;
  rating: number;
  prep_mins: number;
  cuisine_tags: string[];
  dietary_tags: DietaryTag[];
  menu: RestaurantMenuItem[];
}

const DEMO_RESTAURANTS: DemoRestaurant[] = [
  {
    restaurant_id: "swiggy-vdr-kareems-01",
    restaurant_name: "Kareem's Biryani House",
    restaurant_area: "Alkapuri",
    distance_km: 14.5,
    rating: 4.5,
    prep_mins: 24,
    cuisine_tags: ["Biryani", "Mughlai", "North Indian", "High-Protein"],
    dietary_tags: ["NON_VEG", "HALAL", "PURE_VEG"],
    menu: [
      {
        mcp_item_id: "KB-CHK-DUM-01",
        item_name: "Murgh Dum Biryani (Single Bowl + Raita)",
        unit_price_inr: 149,
        dietary_tag: "HALAL",
        protein_g: 32,
        calories: 560,
        keywords: ["biryani", "chicken", "high-protein", "non-veg", "halal"],
      },
      {
        mcp_item_id: "KB-MTN-TIK-02",
        item_name: "Charcoal Chicken Tikka Roll + Mint Chutney",
        unit_price_inr: 135,
        dietary_tag: "HALAL",
        protein_g: 28,
        calories: 440,
        keywords: ["tikka", "roll", "chicken", "high-protein", "non-veg", "halal"],
      },
      {
        mcp_item_id: "KB-PAN-DUM-03",
        item_name: "Subz & Paneer Dum Biryani",
        unit_price_inr: 139,
        dietary_tag: "PURE_VEG",
        protein_g: 21,
        calories: 510,
        keywords: ["biryani", "paneer", "veg"],
      },
    ],
  },
  {
    restaurant_id: "swiggy-vdr-rajthali-02",
    restaurant_name: "Rajasthani Thali & Jain Kitchen",
    restaurant_area: "Sayajigunj",
    distance_km: 15.2,
    rating: 4.6,
    prep_mins: 20,
    cuisine_tags: ["Rajasthani", "Jain", "Thali", "Pure Veg"],
    dietary_tags: ["PURE_VEG", "JAIN"],
    menu: [
      {
        mcp_item_id: "RT-JAIN-THL-01",
        item_name: "Sattvik Jain Mini Thali (Dal Baati + Churma)",
        unit_price_inr: 145,
        dietary_tag: "JAIN",
        protein_g: 18,
        calories: 540,
        keywords: ["jain", "thali", "dal baati", "veg", "no onion", "sattvik"],
      },
      {
        mcp_item_id: "RT-RAJ-KHD-02",
        item_name: "Jain Panchmel Dal Khichdi + Ghee Papad",
        unit_price_inr: 119,
        dietary_tag: "JAIN",
        protein_g: 16,
        calories: 430,
        keywords: ["jain", "khichdi", "light", "comfort", "veg"],
      },
      {
        mcp_item_id: "RT-PANEER-03",
        item_name: "Jodhpuri Paneer Sabzi + 4 Phulka Combo",
        unit_price_inr: 155,
        dietary_tag: "PURE_VEG",
        protein_g: 24,
        calories: 580,
        keywords: ["paneer", "roti", "thali", "veg", "north indian"],
      },
    ],
  },
  {
    restaurant_id: "swiggy-vdr-himalayan-03",
    restaurant_name: "Himalayan Momo & Thukpa Hub",
    restaurant_area: "Fatehgunj",
    distance_km: 13.8,
    rating: 4.4,
    prep_mins: 18,
    cuisine_tags: ["North-East", "Tibetan", "Momos", "Thukpa"],
    dietary_tags: ["NORTH_EAST", "NON_VEG", "PURE_VEG"],
    menu: [
      {
        mcp_item_id: "HM-CHK-THK-01",
        item_name: "Darjeeling Chicken Thukpa Noodle Bowl",
        unit_price_inr: 139,
        dietary_tag: "NORTH_EAST",
        protein_g: 26,
        calories: 460,
        keywords: ["thukpa", "noodles", "chicken", "north-east", "soup", "late night"],
      },
      {
        mcp_item_id: "HM-STM-MOMO-02",
        item_name: "Steamed Pork & Bamboo Shoot Momos (8 pcs)",
        unit_price_inr: 129,
        dietary_tag: "NORTH_EAST",
        protein_g: 22,
        calories: 410,
        keywords: ["momo", "momos", "north-east", "non-veg", "steamed"],
      },
      {
        mcp_item_id: "HM-VEG-MOMO-03",
        item_name: "Himalayan Cheese & Spinach Momos (8 pcs)",
        unit_price_inr: 115,
        dietary_tag: "PURE_VEG",
        protein_g: 15,
        calories: 380,
        keywords: ["momo", "momos", "veg", "cheese"],
      },
    ],
  },
  {
    restaurant_id: "swiggy-vdr-cafefit-04",
    restaurant_name: "CaféFit Protein Bowls",
    restaurant_area: "Ajwa Ring Road",
    distance_km: 11.4,
    rating: 4.7,
    prep_mins: 16,
    cuisine_tags: ["High-Protein", "Bowls", "Salads", "Healthy", "Cold Coffee", "Cafe", "Beverages"],
    dietary_tags: ["NON_VEG", "PURE_VEG"],
    menu: [
      {
        mcp_item_id: "CF-PER-CHK-01",
        item_name: "Peri-Peri Grilled Chicken & Quinoa Bowl (42g Protein)",
        unit_price_inr: 159,
        dietary_tag: "NON_VEG",
        protein_g: 42,
        calories: 490,
        keywords: ["protein", "high-protein", "chicken", "bowl", "gym", "non-veg", "healthy"],
      },
      {
        mcp_item_id: "CF-EGG-PWR-02",
        item_name: "4-Egg Bhurji Brown Rice Macro Bowl",
        unit_price_inr: 125,
        dietary_tag: "NON_VEG",
        protein_g: 29,
        calories: 440,
        keywords: ["protein", "high-protein", "egg", "bowl", "budget", "non-veg"],
      },
      {
        mcp_item_id: "CF-PAN-SOY-03",
        item_name: "Smoked Paneer & Edamame Protein Bowl (34g Protein)",
        unit_price_inr: 149,
        dietary_tag: "PURE_VEG",
        protein_g: 34,
        calories: 465,
        keywords: ["protein", "high-protein", "paneer", "bowl", "veg", "healthy"],
      },
      {
        mcp_item_id: "CF-COLD-COF-04",
        item_name: "Hazelnut Cold Coffee (300ml Chilled)",
        unit_price_inr: 129,
        dietary_tag: "PURE_VEG",
        protein_g: 8,
        calories: 210,
        keywords: ["cold coffee", "coffee", "cold", "hazelnut", "cafe", "beverage", "drink", "late night", "veg"],
      },
      {
        mcp_item_id: "CF-ICE-LAT-05",
        item_name: "Classic Iced Latte (Zero Added Sugar)",
        unit_price_inr: 119,
        dietary_tag: "PURE_VEG",
        protein_g: 7,
        calories: 145,
        keywords: ["cold coffee", "iced latte", "coffee", "latte", "iced", "cold", "cafe", "beverage", "veg"],
      },
      {
        mcp_item_id: "CF-BRW-SHK-06",
        item_name: "Chocolate Brownie Thick Shake (320ml)",
        unit_price_inr: 139,
        dietary_tag: "PURE_VEG",
        protein_g: 9,
        calories: 360,
        keywords: ["chocolate", "brownie", "shake", "milkshake", "thick shake", "dessert", "cafe", "beverage", "veg"],
      },
    ],
  },
  {
    restaurant_id: "swiggy-vdr-pizzadhaba-05",
    restaurant_name: "Pizza Da Dhaba",
    restaurant_area: "Waghodia Road",
    distance_km: 7.6,
    rating: 4.3,
    prep_mins: 17,
    cuisine_tags: ["Pizza", "Pasta", "Late-Night", "Fast Food"],
    dietary_tags: ["PURE_VEG", "NON_VEG", "JAIN"],
    menu: [
      {
        mcp_item_id: "PD-TND-PIZ-01",
        item_name: 'Tandoori Paneer Personal 8" Thin Crust Pizza',
        unit_price_inr: 149,
        dietary_tag: "PURE_VEG",
        protein_g: 19,
        calories: 550,
        keywords: ["pizza", "paneer", "veg", "late night"],
      },
      {
        mcp_item_id: "PD-JAIN-PIZ-02",
        item_name: 'Jain Margherita & Sweet Corn 8" Pizza',
        unit_price_inr: 135,
        dietary_tag: "JAIN",
        protein_g: 14,
        calories: 490,
        keywords: ["pizza", "jain", "veg", "late night"],
      },
      {
        mcp_item_id: "PD-CHK-PAS-03",
        item_name: "Smoky Chicken Alfredo Penne + Garlic Bread",
        unit_price_inr: 159,
        dietary_tag: "NON_VEG",
        protein_g: 27,
        calories: 610,
        keywords: ["pasta", "chicken", "non-veg", "late night"],
      },
    ],
  },
];

const DEMO_PODS: CampusPod[] = [
  {
    id: 1,
    code: "TAGORE_SHASTRI",
    name: "Boys' Cluster: Tagore & Shastri Bhawan",
    short_name: "Tagore & Shastri",
    zone: "North Hostel Campus",
    drop_landmark: "Tagore Bhawan Central Gazebo",
    hostels_summary: "Tagore Bhawan • Shastri Bhawan",
  },
  {
    id: 2,
    code: "TERESA_SAROJINI",
    name: "Girls' Cluster: Teresa & Sarojini Bhawan",
    short_name: "Teresa & Sarojini",
    zone: "East Hostel Campus",
    drop_landmark: "Mother Teresa Bhawan Gate 2",
    hostels_summary: "Teresa Bhawan • Sarojini Bhawan",
  },
  {
    id: 3,
    code: "RATAN_DHYAN",
    name: "Medical & Intl Cluster: Ratan Tata & Dhyan Bhawan",
    short_name: "Ratan Tata & Dhyan",
    zone: "Medical & International Block",
    drop_landmark: "Ratan Tata Bhawan Atrium",
    hostels_summary: "Ratan Tata • Dhyan Bhawan",
  },
  {
    id: 4,
    code: "WAGHODIA_PG",
    name: "Waghodia PG Gate Pod",
    short_name: "Waghodia PG Gate",
    zone: "Campus Main Gate Corridor",
    drop_landmark: "Parul Main Gate Guard Booth B",
    hostels_summary: "Off-Campus PGs • Limda Road",
  },
];

const SIMULATED_NEIGHBORS: [string, string][] = [
  ["Karan", "Tagore C-109"],
  ["Priya", "Shastri B-214"],
  ["Harsh", "Tagore A-302"],
  ["Nisha", "Teresa A-205"],
  ["Manav", "Tagore B-118"],
  ["Ritu", "Sarojini C-310"],
  ["Aditya", "Ratan Tata B-112"],
  ["Simran", "Shastri C-401"],
  ["Yash", "Tagore B-209"],
  ["Komal", "Limda PG #09"],
];

function nowIso(): string {
  return new Date().toISOString();
}

function futureIso(mins: number): string {
  return new Date(Date.now() + mins * 60_000).toISOString();
}

function crateTypeForTag(tag: DietaryTag): CrateType {
  if (tag === "PURE_VEG" || tag === "JAIN") return "PURE_VEG_JAIN";
  return "NON_VEG_HALAL";
}

function crateForTag(tag: DietaryTag): string {
  if (tag === "PURE_VEG" || tag === "JAIN") return "Crate A • Pure Veg & Jain Segregated";
  if (tag === "HALAL") return "Crate B • Non-Veg (Halal) Segregated";
  if (tag === "NORTH_EAST") return "Crate B • Non-Veg & North-East Segregated";
  return "Crate B • Non-Veg Segregated";
}

function makeInitialState() {
  const now = nowIso();
  const makeBatch = (
    id: number,
    pod: CampusPod,
    rest: DemoRestaurant,
    run_slot: string,
    cutoffMins: number,
    etaMins: number,
    current_orders: number,
    status: BatchStatus
  ): BatchSummary => {
    const pooled = current_orders >= 20 ? 15 : 20;
    return {
      id,
      pod_id: pod.id,
      pod_code: pod.code,
      pod_name: pod.name,
      pod_short_name: pod.short_name,
      run_slot,
      cutoff_at: futureIso(cutoffMins),
      eta_at: futureIso(etaMins),
      restaurant_id: rest.restaurant_id,
      restaurant_name: rest.restaurant_name,
      restaurant_area: rest.restaurant_area,
      distance_km: rest.distance_km,
      cuisine_tags: rest.cuisine_tags,
      min_orders: 12,
      target_orders: 20,
      max_capacity: 25,
      current_orders,
      solo_fee_inr: 85,
      pooled_fee_inr: pooled,
      next_tier_orders: current_orders >= 20 ? 25 : 20,
      next_tier_fee_inr: 15,
      savings_vs_solo_inr: 85 - pooled,
      status,
      rider_stage: status === "DISPATCHED" ? 2 : 0,
      merged_into_batch_id: null,
      fallback_note: null,
      mcp_cart_ref: `SWG-MCP-${pod.code.slice(0, 3)}-${rest.restaurant_id.slice(-2)}`,
      created_at: now,
      updated_at: now,
    };
  };

  const batches: BatchSummary[] = [
    makeBatch(1, DEMO_PODS[0], DEMO_RESTAURANTS[0], "7:30 PM Dinner Run", 18, 52, 14, "OPEN"),
    makeBatch(2, DEMO_PODS[0], DEMO_RESTAURANTS[2], "10:30 PM Late-Night Run", 42, 78, 9, "OPEN"),
    makeBatch(3, DEMO_PODS[0], DEMO_RESTAURANTS[3], "7:30 PM Dinner Run", 24, 58, 16, "OPEN"),
    makeBatch(4, DEMO_PODS[1], DEMO_RESTAURANTS[1], "7:30 PM Dinner Run", 21, 55, 18, "OPEN"),
    makeBatch(5, DEMO_PODS[2], DEMO_RESTAURANTS[4], "10:30 PM Late-Night Run", 39, 70, 8, "OPEN"),
    makeBatch(6, DEMO_PODS[3], DEMO_RESTAURANTS[4], "7:30 PM Dinner Run", -5, 18, 21, "DISPATCHED"),
  ];

  const orders: PodOrder[] = [];
  let nextOrderId = 1;
  let nextTokenId = 1;
  const usedSlots = new Map<string, Set<number>>();

  const allocSlot = (batchId: number, ctype: CrateType, preferred?: number): number => {
    const key = `${batchId}:${ctype}`;
    if (!usedSlots.has(key)) {
      usedSlots.set(
        key,
        new Set(batchId === 1 && ctype === "NON_VEG_HALAL" ? [4] : [])
      );
    }
    const taken = usedSlots.get(key)!;
    if (preferred !== undefined) {
      taken.add(preferred);
      return preferred;
    }
    let s = 1;
    while (taken.has(s)) s++;
    taken.add(s);
    return s;
  };

  const pushOrder = (
    batchId: number,
    studentName: string,
    room: string,
    item: RestaurantMenuItem,
    payStatus: PodOrder["payment_status"],
    tokenCode: string,
    pin: string
  ) => {
    const batch = batches.find((b) => b.id === batchId)!;
    const oid = nextOrderId++;
    const tid = nextTokenId++;
    const ctype = crateTypeForTag(item.dietary_tag);
    const slotNum = allocSlot(batchId, ctype, tokenCode === "#PU-TAG-08" ? 4 : undefined);
    const token: PickupToken = {
      id: tid,
      batch_id: batchId,
      pod_order_id: oid,
      token_code: tokenCode,
      qr_hash: `demo-qr-${batchId}-${tid}-${tokenCode.replace("#", "")}`,
      handover_pin: pin,
      crate_label: crateForTag(item.dietary_tag),
      crate_type: ctype,
      slot_number: slotNum,
      status: "LOADED",
      collected_at: null,
      student_name: studentName,
      bhawan_room: room,
    };
    orders.push({
      id: oid,
      batch_id: batchId,
      student_name: studentName,
      bhawan_room: room,
      food_subtotal_inr: item.unit_price_inr,
      delivery_share_inr: batch.pooled_fee_inr,
      student_rewards_applied: false,
      total_payable_inr: item.unit_price_inr + batch.pooled_fee_inr,
      solo_fee_inr: 85,
      savings_inr: 85 - batch.pooled_fee_inr,
      payment_status: payStatus,
      upi_ref: payStatus === "PENDING" ? null : `UPI-TAG-${100 + oid}`,
      mcp_order_ref: `SWG-ORD-TAG-${100 + oid}`,
      created_at: now,
      items: [
        {
          id: oid,
          mcp_item_id: item.mcp_item_id,
          item_name: item.item_name,
          quantity: 1,
          unit_price_inr: item.unit_price_inr,
          dietary_tag: item.dietary_tag,
        },
      ],
      pickup_token: token,
    });
  };

  const kMenu = DEMO_RESTAURANTS[0].menu;
  pushOrder(1, "Aarav", "Tagore B-204", kMenu[0], "PAID", "#PU-TAG-08", "4829");
  pushOrder(1, "Rohan", "Tagore B-204", kMenu[1], "UPI_SENT", "#PU-TAG-09", "7314");
  pushOrder(1, "Sneha", "Shastri A-112", kMenu[2], "PAID", "#PU-TAG-10", "2951");
  pushOrder(1, "Dev", "Tagore B-206", kMenu[0], "PENDING", "#PU-TAG-11", "6104");

  const neighbors: [string, string][] = [
    ["Kabir", "Tagore C-301"],
    ["Vivaan", "Shastri B-108"],
    ["Ishaan", "Tagore A-115"],
    ["Meera", "Shastri C-210"],
    ["Ananya", "Tagore B-312"],
    ["Zoya", "Shastri A-204"],
    ["Siddharth", "Tagore C-118"],
    ["Pranav", "Shastri B-305"],
    ["Nikhil", "Tagore A-402"],
    ["Tanvi", "Shastri C-119"],
  ];
  neighbors.forEach(([name, room], idx) => {
    const item = idx % 3 === 2 ? kMenu[2] : kMenu[0];
    pushOrder(
      1,
      name,
      room,
      item,
      "PAID",
      `#PU-TAG-${String(12 + idx).padStart(2, "0")}`,
      String(3400 + idx * 137)
    );
  });

  pushOrder(2, "Tenzin", "Tagore C-208", DEMO_RESTAURANTS[2].menu[0], "PAID", "#PU-HIM-01", "5120");
  pushOrder(2, "Lobsang", "Shastri B-211", DEMO_RESTAURANTS[2].menu[1], "PAID", "#PU-HIM-02", "8492");
  pushOrder(3, "Arjun", "Tagore A-304", DEMO_RESTAURANTS[3].menu[0], "PAID", "#PU-FIT-01", "1943");
  pushOrder(4, "Diya", "Teresa B-105", DEMO_RESTAURANTS[1].menu[0], "PAID", "#PU-TER-01", "6632");
  pushOrder(5, "Karan", "Ratan Tata C-102", DEMO_RESTAURANTS[4].menu[2], "PAID", "#PU-RAT-01", "7741");
  pushOrder(6, "Neha", "Limda PG #14", DEMO_RESTAURANTS[4].menu[0], "PAID", "#PU-WAG-01", "9025");

  const auditLogs: AuditLog[] = [
    {
      id: 1,
      batch_id: 1,
      layer: "SWIGGY_MCP",
      action: "swiggy_mcp.discover_restaurants",
      summary: "Retrieved Vadodara/Alkapuri menu & base cart for Kareem's Biryani House (14.5 km).",
      payload_json: { provider: "VadodaraSeedProvider", restaurant_id: "swiggy-vdr-kareems-01" },
      created_at: now,
    },
    {
      id: 2,
      batch_id: 1,
      layer: "RASADHARA_ENGINE",
      action: "rasadhara.batch_initialized",
      summary: "7:30 PM Dinner Run opened for Tagore & Shastri Bhawan (14/20 orders, ₹20 pooled fee).",
      payload_json: { pod_code: "TAGORE_SHASTRI", current_orders: 14, pooled_fee_inr: 20 },
      created_at: now,
    },
    {
      id: 3,
      batch_id: 6,
      layer: "RASADHARA_ENGINE",
      action: "rasadhara.tier_unlock_20",
      summary: "Waghodia PG Gate unlocked ₹15 ultra-saver delivery tier at 21 orders & dispatched.",
      payload_json: { pod_code: "WAGHODIA_PG", current_orders: 21, pooled_fee_inr: 15 },
      created_at: now,
    },
  ];

  return {
    pods: DEMO_PODS,
    batches,
    orders,
    auditLogs,
    nextOrderId,
    nextTokenId,
    nextLogId: 4,
  };
}

let state = makeInitialState();

function recomputeOrderShares(batch: BatchSummary) {
  for (const order of state.orders) {
    if (order.batch_id === batch.id) {
      const fee = order.student_rewards_applied ? 0 : batch.pooled_fee_inr;
      order.delivery_share_inr = fee;
      order.total_payable_inr = order.food_subtotal_inr + fee;
      order.savings_inr = Math.max(0, batch.solo_fee_inr - fee);
    }
  }
}

function addAudit(
  batchId: number | null,
  layer: AuditLog["layer"],
  action: string,
  summary: string,
  payload: Record<string, unknown>
) {
  state.auditLogs.unshift({
    id: state.nextLogId++,
    batch_id: batchId,
    layer,
    action,
    summary,
    payload_json: payload,
    created_at: nowIso(),
  });
}

export const demoApi = {
  getPods: (): CampusPod[] => [...state.pods],

  getBatches: (podCode?: string): BatchSummary[] =>
    state.batches
      .filter((b) => !podCode || b.pod_code === podCode)
      .map((b) => ({ ...b })),

  getBatchDetail: (batchId: number): BatchDetail => {
    const batch = state.batches.find((b) => b.id === batchId) || state.batches[0];
    const orders = state.orders.filter((o) => o.batch_id === batch.id).map((o) => ({ ...o }));
    const pickup_tokens = orders
      .map((o) => o.pickup_token)
      .filter((t): t is PickupToken => Boolean(t));
    const audit_logs = state.auditLogs.filter((l) => l.batch_id === batch.id).slice(0, 40);
    return { batch: { ...batch }, orders, pickup_tokens, audit_logs };
  },

  getRestaurantMenu: (restaurantId: string): RestaurantMenuResponse => {
    const rest =
      DEMO_RESTAURANTS.find((r) => r.restaurant_id === restaurantId) || DEMO_RESTAURANTS[0];
    return {
      restaurant: {
        ...rest,
        is_live_mcp: false,
        categories: [
          {
            title: "Campus Pooled Menu",
            items: rest.menu.map((it) => ({ ...it, in_stock: true })),
          },
        ],
      },
      mcp_trace: {
        layer: "SWIGGY_MCP",
        provider: "VadodaraSeedProvider (Demo Mode)",
        tool: "swiggy_mcp.get_menu",
        status: "OK_DEMO_CATALOG",
        latency_ms: 11,
        request: { restaurant_id: rest.restaurant_id },
        response_preview: { restaurant_name: rest.restaurant_name, item_count: rest.menu.length },
        timestamp: nowIso(),
      },
    };
  },

  joinBatch: (
    batchId: number,
    payload: {
      student_name: string;
      bhawan_room: string;
      items: { mcp_item_id: string; quantity: number }[];
    }
  ): { batch: BatchSummary; order: PodOrder; pickup_token: PickupToken; traces: MCPTraceEntry[] } => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    if (batch.status !== "OPEN" && batch.status !== "EXTENDED") {
      throw new Error(`Batch ${batch.id} is ${batch.status} and cannot accept new orders.`);
    }
    if (batch.current_orders >= batch.max_capacity) {
      throw new Error(`Batch ${batch.id} is full (${batch.current_orders}/${batch.max_capacity}).`);
    }

    const rest =
      DEMO_RESTAURANTS.find((r) => r.restaurant_id === batch.restaurant_id) || DEMO_RESTAURANTS[0];
    const reqItem = payload.items[0];
    const menuItem =
      rest.menu.find((m) => m.mcp_item_id === reqItem.mcp_item_id) || rest.menu[0];

    const prevFee = batch.pooled_fee_inr;
    batch.current_orders += 1;
    batch.pooled_fee_inr = batch.current_orders >= 20 ? 15 : 20;
    batch.savings_vs_solo_inr = batch.solo_fee_inr - batch.pooled_fee_inr;
    batch.next_tier_orders = batch.current_orders >= 20 ? batch.max_capacity : batch.target_orders;
    batch.updated_at = nowIso();
    if (batch.current_orders >= batch.max_capacity) {
      batch.status = "LOCKED";
    }
    if (batch.pooled_fee_inr < prevFee) {
      recomputeOrderShares(batch);
    }

    const oid = state.nextOrderId++;
    const tid = state.nextTokenId++;
    const tokenCode = `#PU-${batch.pod_code.slice(0, 3)}-${String(oid + 50).padStart(2, "0")}`;
    const pin = String(1000 + ((oid * 7919) % 9000));
    const subtotal = menuItem.unit_price_inr * (reqItem.quantity || 1);

    const ctype = crateTypeForTag(menuItem.dietary_tag);
    const takenSlots = new Set(
      state.orders
        .filter((o) => o.batch_id === batch.id && o.pickup_token?.crate_type === ctype)
        .map((o) => o.pickup_token?.slot_number || 0)
    );
    let nextSlot = 1;
    while (takenSlots.has(nextSlot)) nextSlot++;

    const token: PickupToken = {
      id: tid,
      batch_id: batch.id,
      pod_order_id: oid,
      token_code: tokenCode,
      qr_hash: `demo-qr-${batch.id}-${oid}`,
      handover_pin: pin,
      crate_label: crateForTag(menuItem.dietary_tag),
      crate_type: ctype,
      slot_number: nextSlot,
      status: "LOADED",
      collected_at: null,
      student_name: payload.student_name,
      bhawan_room: payload.bhawan_room,
    };

    const order: PodOrder = {
      id: oid,
      batch_id: batch.id,
      student_name: payload.student_name,
      bhawan_room: payload.bhawan_room,
      food_subtotal_inr: subtotal,
      delivery_share_inr: batch.pooled_fee_inr,
      student_rewards_applied: false,
      total_payable_inr: subtotal + batch.pooled_fee_inr,
      solo_fee_inr: batch.solo_fee_inr,
      savings_inr: batch.solo_fee_inr - batch.pooled_fee_inr,
      payment_status: "PENDING",
      upi_ref: null,
      mcp_order_ref: `SWG-ORD-DEMO-${oid}`,
      created_at: nowIso(),
      items: [
        {
          id: oid,
          mcp_item_id: menuItem.mcp_item_id,
          item_name: menuItem.item_name,
          quantity: reqItem.quantity || 1,
          unit_price_inr: menuItem.unit_price_inr,
          dietary_tag: menuItem.dietary_tag,
        },
      ],
      pickup_token: token,
    };
    state.orders.push(order);

    const mcpTrace: MCPTraceEntry = {
      layer: "SWIGGY_MCP",
      provider: "VadodaraSeedProvider (Demo Mode)",
      tool: "swiggy_mcp.create_base_cart",
      status: "OK",
      latency_ms: 14,
      request: { restaurant_id: batch.restaurant_id, pod_code: batch.pod_code },
      response_preview: { mcp_order_ref: order.mcp_order_ref, subtotal_inr: subtotal },
      timestamp: nowIso(),
    };
    const engTrace: MCPTraceEntry = {
      layer: "RASADHARA_ENGINE",
      provider: "RasadharaBatchEngine (Demo Mode)",
      tool: "rasadhara.join_batch_locked",
      status: "OK",
      latency_ms: 8,
      request: { batch_id: batch.id, student_name: payload.student_name },
      response_preview: {
        current_orders: batch.current_orders,
        pooled_fee_inr: batch.pooled_fee_inr,
        token_code: tokenCode,
      },
      timestamp: nowIso(),
    };

    addAudit(batch.id, "SWIGGY_MCP", mcpTrace.tool, `Created base cart ${order.mcp_order_ref}.`, mcpTrace.response_preview);
    addAudit(
      batch.id,
      "RASADHARA_ENGINE",
      engTrace.tool,
      `${payload.student_name} joined Batch #${batch.id} (${batch.current_orders}/${batch.target_orders}, ₹${batch.pooled_fee_inr}).`,
      engTrace.response_preview
    );

    return { batch: { ...batch }, order: { ...order }, pickup_token: { ...token }, traces: [mcpTrace, engTrace] };
  },

  simulateNeighborOrder: (batchId: number) => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    const rest =
      DEMO_RESTAURANTS.find((r) => r.restaurant_id === batch.restaurant_id) || DEMO_RESTAURANTS[0];
    const [student_name, bhawan_room] =
      SIMULATED_NEIGHBORS[batch.current_orders % SIMULATED_NEIGHBORS.length];
    const item = rest.menu[batch.current_orders % rest.menu.length];
    return demoApi.joinBatch(batchId, {
      student_name,
      bhawan_room,
      items: [{ mcp_item_id: item.mcp_item_id, quantity: 1 }],
    });
  },

  triggerFallback: (
    batchId: number,
    payload: { strategy: "EXTEND_10M" | "MERGE_POD" | "CANCEL_REFUND"; reason?: string }
  ) => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    const affected = state.orders.filter((o) => o.batch_id === batch.id).length;

    let msg = "";
    if (payload.strategy === "EXTEND_10M") {
      batch.cutoff_at = new Date(new Date(batch.cutoff_at).getTime() + 600_000).toISOString();
      batch.eta_at = new Date(new Date(batch.eta_at).getTime() + 600_000).toISOString();
      batch.status = "EXTENDED";
      msg = `Extended cut-off by +10 mins for ${batch.restaurant_name} (${batch.current_orders}/${batch.min_orders} min).`;
    } else if (payload.strategy === "MERGE_POD") {
      const target = state.batches.find(
        (c) =>
          c.id !== batch.id &&
          (c.status === "OPEN" || c.status === "EXTENDED") &&
          c.current_orders + batch.current_orders <= c.max_capacity
      );
      if (!target) throw new Error("No compatible open batch found with enough capacity to merge.");
      const moved = batch.current_orders;
      target.current_orders = Math.min(target.max_capacity, target.current_orders + moved);
      target.pooled_fee_inr = target.current_orders >= 20 ? 15 : 20;
      target.savings_vs_solo_inr = target.solo_fee_inr - target.pooled_fee_inr;
      for (const o of state.orders) {
        if (o.batch_id === batch.id) {
          o.batch_id = target.id;
          if (o.pickup_token) o.pickup_token.batch_id = target.id;
        }
      }
      recomputeOrderShares(target);
      batch.status = "MERGED";
      batch.merged_into_batch_id = target.id;
      batch.current_orders = 0;
      msg = `Merged ${moved} orders into Batch #${target.id} (${target.pod_short_name} • ${target.restaurant_name}) at ₹${target.pooled_fee_inr} fee.`;
    } else {
      batch.status = "CANCELLED";
      for (const o of state.orders) {
        if (o.batch_id === batch.id) o.payment_status = "REFUNDED";
      }
      msg = `Batch cancelled below minimum (${batch.current_orders}/${batch.min_orders}); instant UPI refunds triggered for ${affected} orders.`;
    }
    batch.fallback_note = payload.reason || msg;
    batch.updated_at = nowIso();
    addAudit(batch.id, "RASADHARA_ENGINE", `rasadhara.fallback_${payload.strategy.toLowerCase()}`, msg, {
      strategy: payload.strategy,
      affected_orders: affected,
    });

    return {
      batch: { ...batch },
      affected_orders: affected,
      message: msg,
      traces: [
        {
          layer: "RASADHARA_ENGINE" as const,
          provider: "RasadharaFallbackEngine (Demo Mode)",
          tool: `rasadhara.fallback.${payload.strategy.toLowerCase()}`,
          status: "OK",
          latency_ms: 9,
          request: { batch_id: batch.id, strategy: payload.strategy },
          response_preview: { status: batch.status, note: msg },
          timestamp: nowIso(),
        },
      ],
    };
  },

  sendUpiSplit: (orderId: number): PodOrder => {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error(`Order ${orderId} not found`);
    order.payment_status = "UPI_SENT";
    order.upi_ref = order.upi_ref || `UPI-DEMO-${order.id}`;
    addAudit(
      order.batch_id,
      "RASADHARA_ENGINE",
      "rasadhara.upi_split_sent",
      `Simulated UPI collect request (₹${order.total_payable_inr}) sent to ${order.student_name}.`,
      { order_id: order.id, upi_ref: order.upi_ref }
    );
    return { ...order };
  },

  markOrderPaid: (orderId: number): PodOrder => {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error(`Order ${orderId} not found`);
    order.payment_status = "PAID";
    order.upi_ref = order.upi_ref || `UPI-DEMO-${order.id}`;
    addAudit(
      order.batch_id,
      "RASADHARA_ENGINE",
      "rasadhara.upi_payment_confirmed",
      `Payment settled for ${order.student_name} (₹${order.total_payable_inr}).`,
      { order_id: order.id, upi_ref: order.upi_ref }
    );
    return { ...order };
  },

  aiDiscover: (payload: {
    prompt: string;
    pod_code?: string;
    max_budget_per_person_inr?: number;
    dietary_tags?: DietaryTag[];
  }): AIDiscoverResponse => {
    const text = payload.prompt.toLowerCase();
    let tags: DietaryTag[] = payload.dietary_tags?.length ? [...payload.dietary_tags] : [];
    if (!tags.length) {
      if (text.includes("jain") || text.includes("sattvik")) tags.push("JAIN");
      if ((text.includes("veg") || text.includes("paneer")) && !text.includes("non-veg")) {
        tags.push("PURE_VEG");
      }
      if (
        text.includes("non-veg") ||
        text.includes("chicken") ||
        text.includes("biryani") ||
        text.includes("protein")
      ) {
        if (!text.includes("paneer")) tags.push("NON_VEG");
      }
      if (text.includes("halal")) tags.push("HALAL");
      if (text.includes("north-east") || text.includes("momo") || text.includes("thukpa")) {
        tags.push("NORTH_EAST");
      }
    }
    const budgetMatch = text.match(/(?:under|below|max|₹|rs\.?)\s*(\d{2,4})/);
    const maxBudget =
      payload.max_budget_per_person_inr ?? (budgetMatch ? Number(budgetMatch[1]) : 180);
    const groupMatch =
      text.match(/(\d{1,2})\s*(?:roommates?|friends?|people|students?)/) ||
      text.match(/\bfor\s+(\d{1,2})\b/);
    const groupSize = groupMatch ? Math.max(1, Number(groupMatch[1])) : 1;

    const fillerWords = new Set([
      "find",
      "search",
      "show",
      "get",
      "give",
      "me",
      "some",
      "good",
      "best",
      "craving",
      "want",
      "looking",
      "please",
      "options",
      "combos",
      "combo",
      "for",
      "with",
      "in",
      "near",
      "at",
      "the",
      "a",
      "an",
    ]);
    const cleanedSearch = text
      .replace(/(?:under|below|max|within)\s*(?:₹|rs\.?|inr)?\s*\d{2,4}\b/g, " ")
      .replace(/(?:₹|rs\.?|inr)\s*\d{2,4}\b/g, " ")
      .replace(/\b\d{2,4}\s*(?:rs|inr|rupees|each|per\s*person)\b/g, " ")
      .replace(/\b(?:for\s+)?\d{1,2}\s*(?:roommates?|friends?|people|persons?|students?|guys|girls)\b/g, " ")
      .replace(/\bfor\s+\d{1,2}\b/g, " ")
      .replace(/\b(?:pure[\s-]+veg|veg\s+only|non[\s-]+veg|vegetarian|no\s+onion|no\s+garlic|north[\s-]+east|northeast|sattvik|jain|halal|veg)\b/g, " ")
      .split(/[^a-z0-9-]+/)
      .filter((t) => t && !fillerWords.has(t))
      .join(" ")
      .trim();

    const presetKws = [
      "biryani",
      "protein",
      "high-protein",
      "bowl",
      "bowls",
      "jain",
      "thali",
      "momo",
      "momos",
      "thukpa",
      "pizza",
      "pasta",
      "cold coffee",
      "coffee",
      "latte",
      "shake",
    ].filter((k) => text.includes(k));
    if (cleanedSearch && !presetKws.includes(cleanedSearch)) {
      presetKws.push(cleanedSearch);
    }

    const filters: AIDiscoverFilters = {
      search_query: cleanedSearch,
      dietary_tags: Array.from(new Set(tags)),
      max_budget_per_person_inr: maxBudget,
      group_size: groupSize,
      cuisine_keywords: presetKws,
      parser_mode: "DETERMINISTIC_FALLBACK",
    };

    const scoreRelevance = (
      itemName: string,
      restName: string,
      keywords: string[]
    ): number => {
      if (!cleanedSearch) return 1;
      const dishBlob = `${itemName} ${keywords.join(" ")}`.toLowerCase();
      const restBlob = restName.toLowerCase();
      const clauses = cleanedSearch.split(/\s+\bor\b\s+|,/).map((c) => c.trim()).filter(Boolean);
      let best = 0;
      for (const clause of clauses) {
        if (dishBlob.includes(clause)) {
          best = Math.max(best, 120);
          continue;
        }
        const toks = clause.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && t !== "and" && t !== "with");
        if (!toks.length) continue;
        const hits = toks.filter(
          (tok) => dishBlob.includes(tok) || (tok.length > 3 && tok.endsWith("s") && dishBlob.includes(tok.slice(0, -1)))
        ).length;
        if (hits === toks.length) best = Math.max(best, 90 + hits * 10);
        else if (toks.length >= 3 && hits >= toks.length - 1) best = Math.max(best, 60 + hits * 10);
      }
      return best;
    };

    const buildCards = (requireRelevance: boolean): Array<{ score: number; rec: AIComboRecommendation }> => {
      const list: Array<{ score: number; rec: AIComboRecommendation }> = [];
      for (const rest of DEMO_RESTAURANTS) {
        const batch =
          state.batches.find(
            (b) =>
              b.restaurant_id === rest.restaurant_id &&
              (!payload.pod_code || b.pod_code === payload.pod_code) &&
              (b.status === "OPEN" || b.status === "EXTENDED")
          ) || state.batches.find((b) => b.restaurant_id === rest.restaurant_id);
        const pooledFee = batch?.pooled_fee_inr ?? 20;
        const soloFee = batch?.solo_fee_inr ?? 85;

        for (const item of rest.menu) {
          if (filters.dietary_tags.length) {
            const matchesTag =
              filters.dietary_tags.includes(item.dietary_tag) ||
              (filters.dietary_tags.includes("NON_VEG") && item.dietary_tag === "HALAL");
            if (!matchesTag) continue;
          }
          const score = scoreRelevance(item.item_name, rest.restaurant_name, item.keywords);
          if (requireRelevance && cleanedSearch && score <= 0) continue;

          const totalPerPerson = item.unit_price_inr + pooledFee;
          const soloTotal = item.unit_price_inr + soloFee;
          const savings = soloTotal - totalPerPerson;
          list.push({
            score,
            rec: {
              restaurant_id: rest.restaurant_id,
              restaurant_name: rest.restaurant_name,
              restaurant_area: rest.restaurant_area,
              distance_km: rest.distance_km,
              batch_id: batch?.id ?? null,
              run_slot: batch?.run_slot ?? "7:30 PM Dinner Run",
              is_live_mcp: false,
              current_orders: batch?.current_orders ?? 12,
              target_orders: batch?.target_orders ?? 20,
              pooled_fee_inr: pooledFee,
              solo_fee_inr: soloFee,
              item: {
                mcp_item_id: item.mcp_item_id,
                item_name: item.item_name,
                unit_price_inr: item.unit_price_inr,
                dietary_tag: item.dietary_tag,
                protein_g: item.protein_g,
                calories: item.calories,
              },
              food_total_for_group_inr: item.unit_price_inr * groupSize,
              delivery_share_per_person_inr: pooledFee,
              total_per_person_inr: totalPerPerson,
              solo_total_per_person_inr: soloTotal,
              savings_per_person_inr: savings,
              within_budget: totalPerPerson <= maxBudget,
              over_budget_by_inr: Math.max(0, totalPerPerson - maxBudget),
              batch_eligible: Boolean(batch && (batch.status === "OPEN" || batch.status === "EXTENDED")),
              match_reason: `${item.protein_g ? `${item.protein_g}g protein • ` : ""}Saves ₹${savings}/person vs solo ₹${soloFee}`,
            },
          });
        }
      }
      return list;
    };

    const scored = buildCards(true);
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        Number(a.rec.within_budget === false) - Number(b.rec.within_budget === false) ||
        a.rec.total_per_person_inr - b.rec.total_per_person_inr
    );
    const recommendations = scored.map((s) => s.rec);

    let notice: string | null = null;
    let popularAlternatives: AIComboRecommendation[] = [];
    if (!recommendations.length && cleanedSearch) {
      notice = `No exact match for '${cleanedSearch}' in active seeded batches — showing popular campus combos below`;
      popularAlternatives = buildCards(false)
        .sort(
          (a, b) =>
            Number(a.rec.within_budget === false) - Number(b.rec.within_budget === false) ||
            a.rec.total_per_person_inr - b.rec.total_per_person_inr
        )
        .slice(0, 3)
        .map((s) => s.rec);
    }

    const mcpTraces: MCPTraceEntry[] = [
      {
        layer: "SWIGGY_MCP",
        provider: "VadodaraSeedProvider (Demo Mode)",
        tool: "swiggy_mcp.discover_restaurants",
        status: recommendations.length ? "OK_DEMO_CATALOG" : "OK_DEMO_CATALOG_NO_MATCH",
        latency_ms: 14,
        request: { area: "Parul University, Waghodia", search_query: cleanedSearch, max_budget_inr: maxBudget },
        response_preview: { matched_count: recommendations.length },
        timestamp: nowIso(),
      },
      {
        layer: "RASADHARA_ENGINE",
        provider: "RasadharaSplitAndEligibilityEngine (Demo Mode)",
        tool: "rasadhara.python_split_and_eligibility",
        status: "OK",
        latency_ms: 4,
        request: { search_query: cleanedSearch, group_size: groupSize, max_budget_per_person_inr: maxBudget },
        response_preview: {
          evaluated_items: recommendations.length,
          within_budget_count: recommendations.filter((r) => r.within_budget).length,
          split_engine: "Deterministic split arithmetic",
        },
        timestamp: nowIso(),
      },
    ];

    return {
      filters,
      source_badge: "SEED_FALLBACK + PYTHON_SPLIT",
      recommendations: recommendations.slice(0, 9),
      popular_alternatives: popularAlternatives,
      notice,
      mcp_traces: mcpTraces,
    };
  },

  getPickupTracking: (batchId: number): PickupTrackingResponse => {
    const batch = state.batches.find((b) => b.id === batchId) || state.batches[0];
    const pod = state.pods.find((p) => p.id === batch.pod_id) || state.pods[0];
    const tokens = state.orders
      .filter((o) => o.batch_id === batch.id)
      .map((o) => o.pickup_token)
      .filter((t): t is PickupToken => Boolean(t));

    const statusStage =
      batch.status === "LOCKED" || batch.status === "PREPARING"
        ? 1
        : batch.status === "DISPATCHED"
          ? 2
          : batch.status === "AT_POD" || batch.status === "COMPLETED"
            ? 3
            : 0;
    const stageIdx = Math.max(batch.rider_stage ?? 0, statusStage);

    return {
      batch: { ...batch },
      pod: { code: pod.code, name: pod.name, drop_landmark: pod.drop_landmark },
      stages: [
        {
          key: "BATCH_AGGREGATING",
          title: "Campus Pod Demand Pooling",
          subtitle: `${batch.current_orders}/${batch.target_orders} orders locked at ${pod.short_name}`,
          completed: stageIdx >= 1 || batch.current_orders >= batch.min_orders,
          active: stageIdx === 0,
        },
        {
          key: "KITCHEN_PREP",
          title: "Vadodara Kitchen Bulk Prep",
          subtitle: `${batch.restaurant_name} (${batch.restaurant_area}) packing segregated Veg/Non-Veg crates`,
          completed: stageIdx >= 2,
          active: stageIdx === 1,
        },
        {
          key: "CORRIDOR_TRANSIT",
          title: `Ajwa–Waghodia Corridor (${batch.distance_km} km)`,
          subtitle: "Single dedicated rider shuttle en route to Parul University",
          completed: stageIdx >= 3,
          active: stageIdx === 2,
        },
        {
          key: "POD_HANDOVER",
          title: `At Pod • ${pod.drop_landmark}`,
          subtitle: "Scan QR token or enter 4-digit PIN for thermal crate handover",
          completed: batch.status === "COMPLETED",
          active: stageIdx === 3 && batch.status !== "COMPLETED",
        },
      ],
      tokens,
      mcp_tracking: { kitchen_state: "PACKED_FOR_CORRIDOR_DISPATCH" },
      mcp_trace: {
        layer: "SWIGGY_MCP",
        provider: "VadodaraSeedProvider (Demo Mode)",
        tool: "swiggy_mcp.get_order_tracking",
        status: "OK",
        latency_ms: 9,
        request: { mcp_order_ref: batch.mcp_cart_ref },
        response_preview: { kitchen_state: "PACKED_FOR_CORRIDOR_DISPATCH" },
        timestamp: nowIso(),
      },
    };
  },

  verifyPickup: (payload: {
    token_code?: string;
    handover_pin?: string;
    qr_hash?: string;
  }): PickupVerifyResponse => {
    const normCode = payload.token_code?.trim().toUpperCase();
    const lookupCode = normCode ? (normCode.startsWith("#") ? normCode : `#${normCode}`) : null;
    const matchOrder = state.orders.find((o) => {
      const t = o.pickup_token;
      if (!t) return false;
      if (lookupCode) return t.token_code === lookupCode;
      if (payload.qr_hash?.trim()) return t.qr_hash === payload.qr_hash.trim();
      if (payload.handover_pin?.trim()) return t.handover_pin === payload.handover_pin.trim();
      return false;
    });

    if (!matchOrder || !matchOrder.pickup_token) {
      return {
        verified: false,
        already_collected: false,
        message: "Invalid pickup token or PIN in Demo Mode.",
      };
    }

    const tok = matchOrder.pickup_token;
    if (payload.handover_pin?.trim() && payload.handover_pin.trim() !== tok.handover_pin) {
      return {
        verified: false,
        already_collected: false,
        message: `PIN mismatch for ${tok.token_code}. Expected ${tok.handover_pin}.`,
        batch_id: tok.batch_id,
      };
    }

    const already = Boolean(tok.collected_at) || tok.status === "COLLECTED";
    if (!already) {
      tok.collected_at = nowIso();
      tok.status = "COLLECTED";
      addAudit(
        tok.batch_id,
        "RASADHARA_ENGINE",
        "rasadhara.pickup_verified",
        `Handover verified for ${tok.token_code} (${matchOrder.student_name}) from ${tok.crate_label}.`,
        { token_code: tok.token_code, collected_at: tok.collected_at }
      );
    }

    return {
      verified: true,
      already_collected: already,
      message: already
        ? `Token ${tok.token_code} was already collected.`
        : `Verified ${tok.token_code} for ${matchOrder.student_name} (${matchOrder.bhawan_room}). Hand over from ${tok.crate_label}.`,
      token: { ...tok },
      batch_id: tok.batch_id,
      student_name: matchOrder.student_name,
      bhawan_room: matchOrder.bhawan_room,
    };
  },

  getOpsOverview: (): OpsOverviewResponse => {
    const active = state.batches.filter((b) => b.status !== "CANCELLED" && b.status !== "MERGED");
    const totalPooled = active.reduce((acc, b) => acc + b.current_orders, 0);
    const totalFee = active.reduce((acc, b) => acc + b.current_orders * b.pooled_fee_inr, 0);
    const savings = active.reduce(
      (acc, b) => acc + b.current_orders * Math.max(0, b.solo_fee_inr - b.pooled_fee_inr),
      0
    );
    const pickup_tokens = state.orders
      .map((o) => o.pickup_token)
      .filter((t): t is PickupToken => Boolean(t))
      .slice(0, 40);

    return {
      total_active_batches: active.length,
      total_pooled_orders: totalPooled,
      avg_orders_per_batch: active.length ? Number((totalPooled / active.length).toFixed(1)) : 0,
      avg_delivery_cost_per_order_inr: totalPooled ? Number((totalFee / totalPooled).toFixed(1)) : 20,
      solo_delivery_benchmark_inr: 85,
      student_savings_total_inr: savings,
      rider_trips_saved: Math.max(0, totalPooled - active.length),
      batches: state.batches.map((b) => ({ ...b })),
      recent_audit_logs: state.auditLogs.slice(0, 30),
      pickup_tokens,
    };
  },

  advanceBatchStatus: (batchId: number, status: BatchStatus): BatchSummary => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    const prev = batch.status;
    batch.status = status;
    if (status === "OPEN" || status === "EXTENDED" || status === "LOCKED") batch.rider_stage = 0;
    else if (status === "PREPARING") batch.rider_stage = 1;
    else if (status === "DISPATCHED") batch.rider_stage = 2;
    else if (status === "AT_POD" || status === "COMPLETED") batch.rider_stage = 3;
    batch.updated_at = nowIso();
    addAudit(
      batch.id,
      "RASADHARA_ENGINE",
      "rasadhara.ops_status_transition",
      `Ops updated Batch #${batch.id} status: ${prev} → ${status}.`,
      { previous_status: prev, new_status: status }
    );
    return { ...batch };
  },

  demoAdvanceRider: (batchId: number): BatchSummary => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    const prevStage = batch.rider_stage ?? 0;
    const nextStage = Math.min(3, prevStage + 1);
    batch.rider_stage = nextStage;
    const stageStatusMap: Record<number, BatchStatus> = {
      0: "LOCKED",
      1: "PREPARING",
      2: "DISPATCHED",
      3: "AT_POD",
    };
    batch.status = stageStatusMap[nextStage];
    batch.updated_at = nowIso();
    addAudit(
      batch.id,
      "RASADHARA_ENGINE",
      "rasadhara.demo_advance_rider",
      `Corridor shuttle advanced for Batch #${batch.id}: stage ${prevStage} → ${nextStage}.`,
      { previous_stage: prevStage, rider_stage: nextStage, status: batch.status }
    );
    return { ...batch };
  },

  toggleOrderRewards: (orderId: number, applied: boolean): RewardsToggleResponse => {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error(`Order ${orderId} not found`);
    const batch = state.batches.find((b) => b.id === order.batch_id)!;
    order.student_rewards_applied = applied;
    order.delivery_share_inr = applied ? 0 : batch.pooled_fee_inr;
    order.total_payable_inr = order.food_subtotal_inr + order.delivery_share_inr;
    order.savings_inr = Math.max(0, batch.solo_fee_inr - order.delivery_share_inr);
    addAudit(
      batch.id,
      "RASADHARA_ENGINE",
      "rasadhara.student_rewards_toggled",
      `Swiggy Student Rewards ${applied ? "applied (₹0 delivery fee)" : `removed (₹${batch.pooled_fee_inr})`} for ${order.student_name}.`,
      { order_id: order.id, student_rewards_applied: applied }
    );
    const batchOrders = state.orders.filter((o) => o.batch_id === batch.id).map((o) => ({ ...o }));
    return {
      order: { ...order },
      batch: { ...batch },
      orders: batchOrders,
    };
  },

  getBatchCrates: (batchId: number): BatchCratesResponse => {
    const tokens = state.orders
      .filter((o) => o.batch_id === batchId)
      .map((o) => o.pickup_token)
      .filter((t): t is PickupToken => Boolean(t));

    const buildCompartment = (
      crateType: CrateType,
      label: string,
      baseCapacity: number,
      tempC: number,
      crateTokens: PickupToken[]
    ): CrateCompartment => {
      const maxSlot = crateTokens.reduce((acc, t) => Math.max(acc, t.slot_number || 0), 0);
      const capacity = Math.max(baseCapacity, maxSlot, crateTokens.length);
      const slots: CrateSlot[] = Array.from({ length: capacity }, (_, i) => ({
        slot_number: i + 1,
        status: "Empty",
      }));
      for (const tok of crateTokens) {
        let idx = Math.max(0, Math.min(capacity - 1, (tok.slot_number || 1) - 1));
        if (slots[idx].status !== "Empty") {
          const free = slots.findIndex((s) => s.status === "Empty");
          if (free >= 0) idx = free;
        }
        const collected = Boolean(tok.collected_at) || tok.status === "COLLECTED";
        slots[idx] = {
          slot_number: idx + 1,
          status: collected ? "Collected" : "Loaded",
          token_code: tok.token_code,
          student_name: tok.student_name ?? null,
          token: { ...tok },
        };
      }
      return {
        crate_type: crateType,
        label,
        capacity,
        filled: slots.filter((s) => s.status !== "Empty").length,
        collected: slots.filter((s) => s.status === "Collected").length,
        temp_c: tempC,
        slots,
      };
    };

    const crateATokens = tokens.filter((t) => t.crate_type === "PURE_VEG_JAIN");
    const crateBTokens = tokens.filter((t) => t.crate_type !== "PURE_VEG_JAIN");
    return {
      batch_id: batchId,
      crate_a: buildCompartment("PURE_VEG_JAIN", "Crate A — Pure Veg & Jain Only", 14, 66, crateATokens),
      crate_b: buildCompartment("NON_VEG_HALAL", "Crate B — Non-Veg & Halal Segregated", 10, 64, crateBTokens),
      tokens: tokens.map((t) => ({ ...t })),
    };
  },

  demoFillBatchTo20: (batchId: number): BatchSummary => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    if (batch.status !== "OPEN" && batch.status !== "EXTENDED") {
      batch.status = "OPEN";
    }
    while (batch.current_orders < 20) {
      demoApi.simulateNeighborOrder(batchId);
    }
    const updated = state.batches.find((b) => b.id === batchId)!;
    return { ...updated };
  },

  demoTriggerUnderfill: (batchId: number): BatchSummary => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);
    batch.current_orders = 9;
    batch.pooled_fee_inr = 20;
    batch.savings_vs_solo_inr = batch.solo_fee_inr - 20;
    batch.next_tier_orders = 20;
    batch.status = "OPEN";
    batch.rider_stage = 0;
    batch.fallback_note = null;
    batch.updated_at = nowIso();
    recomputeOrderShares(batch);
    addAudit(
      batch.id,
      "RASADHARA_ENGINE",
      "rasadhara.demo_underfill_triggered",
      `Demo trigger set Batch #${batch.id} to 9/12 min orders for fallback simulation.`,
      { current_orders: 9, min_orders: batch.min_orders }
    );
    return { ...batch };
  },

  demoResetState: (): { reset: boolean } => {
    state = makeInitialState();
    return { reset: true };
  },

  getMcpStatus: (): MCPStatusResponse => ({
    mode: "SEED_FALLBACK",
    connected: false,
    tools_discovered: 0,
    active_address: null,
    cache_backend: "memory_fallback",
    cooldown_seconds_remaining: 0,
    reauth_required: false,
    live_mcp_enabled: false,
  }),
};
