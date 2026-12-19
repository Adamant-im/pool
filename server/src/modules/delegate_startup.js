import {
  DELEGATE_STARTUP_MAX_RETRY_DELAY,
  DELEGATE_STARTUP_RETRY_DELAY,
} from '../defines.js';

/**
 * @typedef {object} DelegateLookupResult
 * @property {'ready'|'not-found'|'retry'} status Lookup outcome
 * @property {object} [delegate] Loaded delegate state when the lookup is ready
 * @property {string} [errorMessage] Node response or transport error
 */

/**
 * Classifies an ADAMANT delegate lookup result without hiding transient errors.
 * @param {object} response ADAMANT API response
 * @param {object} [delegate] Loaded delegate state
 * @returns {DelegateLookupResult} Classified lookup result
 */
export function buildDelegateLookupResult(response, delegate) {
  if (response?.success === true && delegate) {
    return {
      status: 'ready',
      delegate,
    };
  }

  const errorMessage = typeof response?.errorMessage === 'string' && response.errorMessage.trim()
    ? response.errorMessage.trim()
    : 'The ADAMANT node did not return delegate data';

  return {
    status: /\bdelegate not found\b/i.test(errorMessage) ? 'not-found' : 'retry',
    errorMessage,
  };
}

/**
 * Waits until a delegate lookup either succeeds or proves the account is not a delegate.
 * @param {() => Promise<DelegateLookupResult>} lookupDelegate Delegate lookup operation
 * @param {object} [options] Retry behavior
 * @param {number} [options.initialDelay] Initial retry delay in milliseconds
 * @param {number} [options.maxDelay] Maximum retry delay in milliseconds
 * @param {(delay: number) => Promise<void>} [options.wait] Injectable delay implementation
 * @param {(errorMessage: string, delay: number) => void} [options.onRetry] Retry observer
 * @returns {Promise<DelegateLookupResult>} Successful or permanently failed lookup result
 */
export async function waitForDelegate(lookupDelegate, options = {}) {
  const {
    initialDelay = DELEGATE_STARTUP_RETRY_DELAY,
    maxDelay = DELEGATE_STARTUP_MAX_RETRY_DELAY,
    wait = waitForRetry,
    onRetry = () => {},
  } = options;

  let retryDelay = initialDelay;
  const boundedMaxDelay = Math.max(initialDelay, maxDelay);

  while (true) {
    let result;

    try {
      result = await lookupDelegate();
    } catch (error) {
      result = {
        status: 'retry',
        errorMessage: error instanceof Error ? error.message : String(error),
      };
    }

    if (result?.status === 'ready' || result?.status === 'not-found') {
      return result;
    }

    const errorMessage = result?.errorMessage || 'The delegate lookup returned an invalid result';

    onRetry(errorMessage, retryDelay);
    await wait(retryDelay);
    retryDelay = Math.min(retryDelay * 2, boundedMaxDelay);
  }
}

/**
 * Waits for the requested retry delay.
 * @param {number} delay Delay in milliseconds
 * @returns {Promise<void>} Resolves after the delay
 */
function waitForRetry(delay) {
  return new Promise((resolve) => setTimeout(resolve, delay));
}
