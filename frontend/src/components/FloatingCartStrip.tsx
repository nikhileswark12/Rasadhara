import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ShoppingBag } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { LocalCartItem } from "../api/types";

interface FloatingCartStripProps {
  items: LocalCartItem[];
  studentRewardsEnabled: boolean;
}

export const FloatingCartStrip: React.FC<FloatingCartStripProps> = ({
  items,
  studentRewardsEnabled,
}) => {
  const navigate = useNavigate();

  const count = items.reduce((acc, it) => acc + it.quantity, 0);
  const subtotal = items.reduce((acc, it) => acc + it.unit_price_inr * it.quantity, 0);
  const activeFee = items[0]?.pooled_fee_inr ?? 20;
  const soloFee = items[0]?.solo_fee_inr ?? 85;
  const savings = Math.max(0, soloFee - (studentRewardsEnabled ? 0 : activeFee));

  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ y: 72, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 72, opacity: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 24 }}
          className="fixed bottom-3 left-0 right-0 z-40 mx-auto max-w-4xl px-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1BA672] px-4 py-3 text-white shadow-xl ring-1 ring-black/10 dark:shadow-black/50 dark:ring-white/15 sm:px-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                <ShoppingBag className="h-4 w-4 text-white" />
              </div>
              <div>
                <div className="tabular-nums text-sm font-extrabold">
                  {count} {count === 1 ? "Item" : "Items"} | ₹{subtotal}{" "}
                  <span className="font-semibold text-emerald-100">
                    • Saving ₹{savings} vs Solo
                  </span>
                </div>
                <div className="text-[11px] font-medium text-emerald-50">
                  {items[0]?.restaurant_name} • Pooled campus pod pricing active
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate("/pod-cart")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#1BA672] shadow-sm transition hover:bg-emerald-50"
            >
              View Pod Cart <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
