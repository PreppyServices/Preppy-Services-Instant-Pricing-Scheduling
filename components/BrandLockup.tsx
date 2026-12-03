type BrandLockupPlacement = "header" | "hero" | "footer" | "confirm";

type BrandLockupProps = {
  placement: BrandLockupPlacement;
  className?: string;
  priority?: boolean;
};

const SRC = "/brand/PREPPY-10-navy-horizontal.svg";

export default function BrandLockup({ placement, className = "", priority = false }: BrandLockupProps) {
  const named = placement === "header" || placement === "hero" || placement === "confirm";
  return (
    <img
      src={SRC}
      alt={named ? "Preppy Services" : ""}
      width={333}
      height={143}
      data-brand-lockup={placement}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={`max-w-full object-contain ${className}`}
    />
  );
}
