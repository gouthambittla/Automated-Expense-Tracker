const getBaseUrl = () => {
    if (process.env.EXPO_PUBLIC_API_URL) {
        return process.env.EXPO_PUBLIC_API_URL;
    }

    // Fallback for local development when EXPO_PUBLIC_API_URL is unset
    return 'http://localhost:5000';
};

export const API_BASE_URL = getBaseUrl();
