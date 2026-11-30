import Image from "next/image";

/**
 * The WhyQL mark. It is always paired with the wordmark or an aria-label, so
 * the image itself stays decorative for assistive technology.
 */
export default function BrandLogo({
  className = "",
  preload = false,
}: {
  className?: string;
  preload?: boolean;
}) {
  return (
    <Image
      src="/whyqllogo.png"
      alt=""
      width={300}
      height={205}
      preload={preload}
      className={`w-auto shrink-0 ${className}`}
    />
  );
}
