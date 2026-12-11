import mongoose from 'mongoose';

/**
 * Runs an operation inside a MongoDB multi-document transaction when supported
 * (Atlas / replica set). Falls back safely to non-transactional execution on
 * standalone mongod instances while preserving atomic conditional updates and
 * unique index idempotency guarantees.
 */
export async function runWithOptionalTransaction<T>(
  work: (session: mongoose.ClientSession | null) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err: any) {
    const msg = String(err?.message || '');
    const isStandaloneTopology =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      msg.includes('Transaction numbers are only allowed on a replica set') ||
      msg.includes('does not support transactions');

    if (isStandaloneTopology) {
      return await work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
