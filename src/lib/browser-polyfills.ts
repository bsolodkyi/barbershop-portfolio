// Next's browser targets include versions that support URL but lack URL.canParse.
if (!URL.canParse) {
  Object.defineProperty(URL, "canParse", {
    configurable: true,
    writable: true,
    value(url: string | URL, base?: string | URL) {
      try {
        new URL(url, base);
        return true;
      } catch {
        return false;
      }
    },
  });
}
