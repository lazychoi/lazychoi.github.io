/* ══════════════════════════════════════════════════════
   auth-role.js — Supabase 사용자 역할(admin / meal_editor) 조회 헬퍼
   - onAuthStateChange 콜백 내부에서 직접 await rpc()를 호출하면
     Supabase auth lock과 교착될 수 있으므로, 호출 측에서 setTimeout(..., 0)으로 분리해 사용합니다.
   ══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  async function fetchUserRole(supabaseClient, user) {
    if (!supabaseClient || !user) {
      return { role: null, isAdmin: false, canEditMeals: false };
    }

    try {
      const { data, error } = await supabaseClient.rpc('get_my_role');
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        const code = String(error.code || '');
        const isMissingRpc =
          code === '42883' ||
          code === 'PGRST202' ||
          msg.includes('get_my_role') ||
          msg.includes('does not exist') ||
          msg.includes('could not find the function');

        // SQL 마이그레이션(create_meal_tables.sql) 적용 전에는 기존 관리자 호환 동작 유지
        if (isMissingRpc) {
          return { role: 'admin', isAdmin: true, canEditMeals: true, fallback: true };
        }
        console.warn('[AuthRole] Failed to fetch role:', error);
        return { role: null, isAdmin: false, canEditMeals: false };
      }

      const role = typeof data === 'string' && data.trim() ? data.trim() : null;
      return {
        role,
        isAdmin: role === 'admin',
        canEditMeals: role === 'admin' || role === 'meal_editor'
      };
    } catch (err) {
      console.warn('[AuthRole] Unexpected role lookup error:', err);
      return { role: null, isAdmin: false, canEditMeals: false };
    }
  }

  window.AppAuthRole = {
    fetchUserRole
  };
})();
