    declare global {
      namespace NodeJS {
        interface ProcessEnv {
          REACT_APP_SUPA_KEY: string;
          REACT_APP_SUPA_URL: string;
          // Add other environment variables here with their expected types
        }
      }
    }
    export {}; // Important for global declarations