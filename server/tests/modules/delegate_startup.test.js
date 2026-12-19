import { jest } from '@jest/globals';

import {
  buildDelegateLookupResult,
  waitForDelegate,
} from '../../src/modules/delegate_startup.js';

describe('delegate startup', () => {
  describe('buildDelegateLookupResult', () => {
    it('returns the loaded delegate when the node confirms it', () => {
      const delegate = { username: 'test-delegate' };

      expect(buildDelegateLookupResult({ success: true }, delegate)).toEqual({
        status: 'ready',
        delegate,
      });
    });

    it('treats a confirmed missing delegate as a permanent failure', () => {
      expect(buildDelegateLookupResult({
        success: false,
        errorMessage: 'Delegate not found',
      })).toEqual({
        status: 'not-found',
        errorMessage: 'Delegate not found',
      });
    });

    it('treats transport and readiness errors as retryable', () => {
      expect(buildDelegateLookupResult({
        success: false,
        errorMessage: 'Request failed with ECONNREFUSED',
      })).toEqual({
        status: 'retry',
        errorMessage: 'Request failed with ECONNREFUSED',
      });
    });

    it('treats a malformed successful response as retryable', () => {
      expect(buildDelegateLookupResult({ success: true })).toEqual({
        status: 'retry',
        errorMessage: 'The ADAMANT node did not return delegate data',
      });
    });
  });

  describe('waitForDelegate', () => {
    it('returns immediately when the delegate is ready', async () => {
      const result = {
        status: 'ready',
        delegate: { username: 'test-delegate' },
      };
      const lookupDelegate = jest.fn().mockResolvedValue(result);
      const wait = jest.fn();

      await expect(waitForDelegate(lookupDelegate, { wait })).resolves.toBe(result);
      expect(lookupDelegate).toHaveBeenCalledTimes(1);
      expect(wait).not.toHaveBeenCalled();
    });

    it('does not retry after the node confirms the account is not a delegate', async () => {
      const result = {
        status: 'not-found',
        errorMessage: 'Delegate not found',
      };
      const wait = jest.fn();

      await expect(waitForDelegate(
          async () => result,
          { wait },
      )).resolves.toBe(result);
      expect(wait).not.toHaveBeenCalled();
    });

    it('uses capped exponential backoff for retryable failures', async () => {
      const readyResult = {
        status: 'ready',
        delegate: { username: 'test-delegate' },
      };
      const lookupDelegate = jest.fn()
          .mockResolvedValueOnce({ status: 'retry', errorMessage: 'node loading' })
          .mockResolvedValueOnce({ status: 'retry', errorMessage: 'node loading' })
          .mockResolvedValueOnce({ status: 'retry', errorMessage: 'node loading' })
          .mockResolvedValueOnce(readyResult);
      const wait = jest.fn().mockResolvedValue(undefined);
      const onRetry = jest.fn();

      await expect(waitForDelegate(lookupDelegate, {
        initialDelay: 10,
        maxDelay: 20,
        wait,
        onRetry,
      })).resolves.toBe(readyResult);

      expect(wait.mock.calls.map(([delay]) => delay)).toEqual([10, 20, 20]);
      expect(onRetry).toHaveBeenCalledTimes(3);
    });

    it('retries unexpected lookup exceptions as transient failures', async () => {
      const readyResult = {
        status: 'ready',
        delegate: { username: 'test-delegate' },
      };
      const lookupDelegate = jest.fn()
          .mockRejectedValueOnce(new Error('socket closed'))
          .mockResolvedValueOnce(readyResult);
      const wait = jest.fn().mockResolvedValue(undefined);
      const onRetry = jest.fn();

      await expect(waitForDelegate(lookupDelegate, {
        initialDelay: 10,
        wait,
        onRetry,
      })).resolves.toBe(readyResult);

      expect(onRetry).toHaveBeenCalledWith('socket closed', 10);
    });
  });
});
