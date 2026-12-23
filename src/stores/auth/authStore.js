import { financial } from "./financial.mjs";
import {
  create,
} from "zustand";

const defaultState =
  {

    authenticated:
      false,

    accessToken:
      null,

    refreshToken:
      null,

    profile:
      null,

  };

const useAuthStore =
  create(
    (
      set
    ) => ({

      ...defaultState,

      financial,
      exchangeFinancial(action, proof, eventProof) {
        const {authenticated,profile}=useAuthStore.getState();
        if(!authenticated || !profile?.id) throw Error('FINANCIAL_HOLD');
        return financial.exchange(action,proof,profile.id,eventProof);
      },

      setSession:
        ({
          accessToken,
          refreshToken,
          profile,
        }) => {

          void financial.clear().catch(() => {});
          set({

            authenticated:
              true,

            accessToken:
              accessToken || null,

            refreshToken:
              refreshToken || null,

            profile:
              profile || null,

          });

        },

      updateProfile:
        (
          profile
        ) => {

          void financial.clear().catch(() => {});
          set({

            profile:
              profile || null,

          });

        },

      clearSession:
        () => {

          void financial.clear().catch(() => {});
          set({
            ...defaultState,
          });

        },

    })
  );

export default
  useAuthStore;