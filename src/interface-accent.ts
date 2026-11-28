export function setInterfaceAccent(root: HTMLElement, accent?: string) {
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) {
    root.style.removeProperty('--interface-accent');
    root.style.removeProperty('--interface-accent-ink');
    return;
  }

  const channels = accent.slice(1).match(/../g)!.map(channel => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  const luminance = .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
  root.style.setProperty('--interface-accent', accent);
  root.style.setProperty('--interface-accent-ink', luminance > .179 ? '#000' : '#fff');
}
