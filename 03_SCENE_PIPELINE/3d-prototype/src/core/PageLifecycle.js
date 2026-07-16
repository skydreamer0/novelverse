export function shouldTeardownForPageHide(event = {}) {
  return event.persisted !== true;
}

export function createPageHideHandler(teardown) {
  if (typeof teardown !== 'function') {
    throw new TypeError('Page lifecycle teardown must be a function');
  }
  let handled = false;
  return (event) => {
    if (handled || !shouldTeardownForPageHide(event)) return false;
    handled = true;
    teardown();
    return true;
  };
}
