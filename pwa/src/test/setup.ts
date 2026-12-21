import '@testing-library/jest-dom/vitest'

// jsdom has <dialog> without its methods.
if (typeof HTMLDialogElement !== 'undefined') {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void }
  if (!proto.showModal || !String(proto.showModal).includes('[native code]')) {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }
}

// Nor can it hold on to a pointer (the pattern's pad does, auth/PatternPad.tsx).
if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.setPointerCapture) HTMLElement.prototype.setPointerCapture = () => {}

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
