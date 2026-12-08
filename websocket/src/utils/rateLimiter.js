'use strict';

class SlidingWindowRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  /**
   * Returns true if allowed, false if limit exceeded.
   */
  allow(key, maxEvents, windowMs) {
    const now = Date.now();
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    const cutoff = now - windowMs;
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }
    if (list.length >= maxEvents) {
      return false;
    }
    list.push(now);
    return true;
  }

  cleanup(maxAgeMs = 120000) {
    const cutoff = Date.now() - maxAgeMs;
    for (const [key, list] of this.buckets.entries()) {
      while (list.length > 0 && list[0] <= cutoff) {
        list.shift();
      }
      if (list.length === 0) {
        this.buckets.delete(key);
      }
    }
  }
}

module.exports = { SlidingWindowRateLimiter };
