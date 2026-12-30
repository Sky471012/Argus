export function LogoMark({ size = 32, className = '' }) {
  return (
    <img
      src="/ARGUS-logo.webp"
      alt=""
      width={size}
      height={size}
      className={`lp-logo-mark ${className}`.trim()}
    />
  );
}

export function LogoFull({ height = 28, className = '' }) {
  return (
    <img
      src="/ARGUS-logo-with-text.webp"
      alt="Argus"
      height={height}
      className={`lp-logo-full ${className}`.trim()}
    />
  );
}

export function LogoText({ height = 22, className = '' }) {
  return (
    <img
      src="/ARGUS-text.webp"
      alt="Argus"
      height={height}
      className={`lp-logo-text ${className}`.trim()}
    />
  );
}
