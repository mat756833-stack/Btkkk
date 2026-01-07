// /js/withdraw-simple.js
import { auth, db } from './firebase.js';
import {
  doc, runTransaction, serverTimestamp,
  getDoc, updateDoc, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.14.0/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.0/firebase-auth.js";

/* UI selectors */
const amountInput = document.getElementById('withdraw-amount');
const phoneInput = document.getElementById('withdraw-phone');
const submitBtn = document.getElementById('withdraw-submit');
const withdrawMsg = document.getElementById('withdraw-msg');
const withdrawTableBody = document.querySelector('#withdraw-table tbody');
const methodBtns = document.querySelectorAll('.method-btn');

let selectedMethod = 'bkash';
methodBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    methodBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMethod = btn.dataset.method;
  });
});

function showMsg(text, isError = false) {
  if (!withdrawMsg) return;
  withdrawMsg.style.color = isError ? 'crimson' : 'green';
  withdrawMsg.textContent = text;
  setTimeout(() => { if (withdrawMsg) withdrawMsg.textContent = ''; }, 6000);
}
function validPhone(phone) { return /^01\d{9}$/.test(phone); }

/* সহজ withdrawal - শুধু user ডকুমেন্টে */
async function requestWithdraw(user, amount, phone, method) {
  if (!user) throw new Error('Not signed in');

  const userDocRef = doc(db, 'users', user.uid);

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userDocRef);
      if (!userSnap.exists()) throw new Error('User doc not found');

      const curBal = Number(userSnap.data().balance || 0);
      if (isNaN(curBal)) throw new Error('Invalid server balance');
      if (curBal < 500) throw new Error('Minimum balance ৳500 required');
      if (curBal < amount) throw new Error('Insufficient balance');

      const newBal = +(curBal - amount).toFixed(2);

      // withdrawal entry তৈরি
      const entry = {
        amount,
        phone,
        method,
        status: 'pending', // pending/approved/rejected
        createdAt: Date.now(),
        requestId: Date.now().toString() // ইউনিক আইডি হিসেবে timestamp
      };

      // balance আপডেট এবং withdrawalHistory-তে যোগ
      tx.update(userDocRef, {
        balance: newBal,
        updatedAt: serverTimestamp(),
        withdrawHistory: arrayUnion(entry)
      });
    });

    return { success: true };
  } catch (err) {
    console.error('withdraw transaction error:', err);
    return { success: false, message: err.message || 'Transaction failed' };
  }
}

/* withdrawal হিস্ট্রি লোড */
async function loadWithdrawHistory(uid) {
  if (!withdrawTableBody) return;
  withdrawTableBody.innerHTML = '<tr><td colspan="5">Loading...</td></tr>';

  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      const hist = data.withdrawHistory || [];
      if (!hist.length) {
        withdrawTableBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">No history</td></tr>';
        return;
      }
      // নতুন থেকে পুরোনো সাজানো
      hist.sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0));
      withdrawTableBody.innerHTML = '';
      hist.forEach(d => {
        const date = d.createdAt ? new Date(d.createdAt).toLocaleString() : '-';
        const statusColor = d.status === 'approved' ? 'green' : 
                           d.status === 'rejected' ? 'crimson' : 
                           d.status === 'pending' ? 'orange' : 'gray';
        const row = `<tr>
          <td>${date}</td>
          <td>${d.method||'-'}</td>
          <td>${d.phone||'-'}</td>
          <td>৳${d.amount}</td>
          <td style="color:${statusColor}; font-weight:500">${d.status||'pending'}</td>
        </tr>`;
        withdrawTableBody.insertAdjacentHTML('beforeend', row);
      });
    } else {
      withdrawTableBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">No history</td></tr>';
    }
  } catch (err) {
    console.error('loadWithdrawHistory failed:', err);
    withdrawTableBody.innerHTML = '<tr><td colspan="5" style="color:crimson">Could not load history</td></tr>';
  }
}

/* Submit handler */
submitBtn?.addEventListener('click', async () => {
  const amount = parseFloat(amountInput?.value || 0);
  const phone = (phoneInput?.value || '').trim();

  if (isNaN(amount) || amount < 500) { showMsg('Minimum ৳500 required', true); return; }
  if (!validPhone(phone)) { showMsg('Invalid phone number', true); return; }

  const user = auth.currentUser;
  if (!user) { showMsg('Sign in first', true); return; }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Processing...';

  const res = await requestWithdraw(user, amount, phone, selectedMethod);
  if (res.success) {
    showMsg('Withdraw request submitted!');
    amountInput.value = '';
    phoneInput.value = '';
    await loadWithdrawHistory(user.uid);
  } else {
    showMsg('Error: ' + res.message, true);
  }

  submitBtn.disabled = false;
  submitBtn.textContent = 'Withdraw Request';
});

/* Auth listener */
onAuthStateChanged(auth, async (user) => {
  if (user) {
    console.log('Signed in UID=', user.uid);
    await loadWithdrawHistory(user.uid);
  } else {
    if (withdrawTableBody) withdrawTableBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">Sign in to see history</td></tr>';
  }
});