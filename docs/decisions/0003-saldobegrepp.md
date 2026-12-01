# 0003 Saldobegrepp och verkliga pengar

**Beslut:** Bara bokförda, ej ersatta transaktioner och bankens rapporterade saldo är
verkliga pengar. Allt annat härleds:

1. Faktiskt saldo = bankens senaste saldo om kontot är kopplat, annars ingående saldo + bokförda transaktioner.
2. Reserverat = summan av avsättningar till sparmål (liggare i `goal_allocations`). Flyttar inga pengar.
3. Tillgängligt = faktiskt − reserverat.
4. Fritt att använda = tillgängligt − planerade utgifter före nästa inkomst − buffert.
5. Prognos = tillgängligt + förväntade inkomster − planerade och uppskattade utgifter. Sparas aldrig som transaktioner.

**Dubbletter:** `unique (account_id, external_id)` hindrar dubbelimport. En manuell
transaktion som matchar en importerad markeras `replaced_by` och räknas inte längre.

**Implementation:** `src/lib/finance/balance.ts` (med tester) och vyn `account_balances`.
