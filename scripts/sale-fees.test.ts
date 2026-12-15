import assert from 'node:assert/strict';
import {
  PLATFORM_FEE_RATE, QPAY_FEE_RATE, addSale, emptyFees, feePercentLabel, payoutBuckets,
  splitStandardSale, withdrawableBalance,
} from '../src/lib/saleFees.ts';

assert.equal(QPAY_FEE_RATE, 0.01);
assert.equal(PLATFORM_FEE_RATE, 0.03);
assert.equal(feePercentLabel(QPAY_FEE_RATE), '1%');
assert.equal(feePercentLabel(PLATFORM_FEE_RATE), '3%');

// 90,000₮ нэг борлуулалт, цомгийн эзэн өөрөө зурагчин (owner_commission 10%).
const one = splitStandardSale(90000, 0.1);
assert.equal(one.qpay, 900);
assert.equal(one.platform, 2700);
assert.equal(one.owner, 9000);
assert.equal(one.pool, 77400);
assert.equal(one.toOwnerPhotographer, 86400);
assert.equal(one.toOwnerPhotographer, 90000 - 900 - 2700);

// «НПГ 95 жил» шиг: 30 борлуулалт, нийт 90,000₮, бүгд эзний зураг.
let totals = emptyFees();
for (let i = 0; i < 30; i++) {
  const line = splitStandardSale(3000, 0.1);
  totals = addSale(totals, {
    gross: 3000,
    qpay: line.qpay,
    platform: line.platform,
    owner: line.owner,
    photographerPool: line.pool,
    photographerIsOwner: true,
  }, 'photographer');
}
assert.equal(totals.gross, 90000);
assert.equal(totals.siteFee, 2700);
assert.equal(totals.qpayFee, 900);
assert.equal(totals.toPerson, 86400);
assert.equal(totals.other, 0);

const asCreator = addSale(emptyFees(), {
  gross: 90000, qpay: 900, platform: 2700, owner: 9000, photographerPool: 77400, photographerIsOwner: true,
}, 'album-owner');
assert.equal(asCreator.toPerson, 86400);

assert.equal(withdrawableBalance({ pending_balance: 86400, settled_balance: 0 }), 86400);
assert.equal(withdrawableBalance({ pending_balance: 1000, settled_balance: 2500 }), 3500);
assert.deepEqual(
  payoutBuckets([
    { amount: 10000, status: 'paid' },
    { amount: 5000, status: 'pending' },
    { amount: 2000, status: 'approved' },
    { amount: 1, status: 'rejected' },
  ]),
  { paid: 10000, pending: 7000 },
);
