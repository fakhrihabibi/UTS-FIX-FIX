'use client';

import { ApolloClient, InMemoryCache, ApolloProvider, createHttpLink, split } from '@apollo/client';
import { setContext } from '@apollo/client/link/context';
// Import baru
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { createClient } from 'graphql-ws';
import { getMainDefinition } from '@apollo/client/utilities';

// 1. Setup HTTP Link (untuk queries/mutations)
const httpLink = createHttpLink({
  uri: process.env.NEXT_PUBLIC_GRAPHQL_URL || 'http://localhost:4000/graphql',
});

// 2. Setup Auth Link (menambahkan token ke HTTP requests)
const authLink = setContext((_, { headers }) => {
  let token = null;
  if (typeof window !== 'undefined') {
    token = localStorage.getItem('token');
  }
  return {
    headers: {
      ...headers,
      authorization: token ? `Bearer ${token}` : "",
    }
  }
});

const httpAuthLink = authLink.concat(httpLink);

// 3. Setup WebSocket Link (untuk subscriptions/notifikasi)
let wsLink: GraphQLWsLink | null = null;
if (typeof window !== 'undefined') {
  // Ganti http:// dengan ws://
  const wsUri = (process.env.NEXT_PUBLIC_GRAPHQL_URL || 'http://localhost:4000/graphql')
    .replace(/^http/, 'ws');

  wsLink = new GraphQLWsLink(createClient({
    url: wsUri,
    connectionParams: () => {
      // INI BAGIAN PENTING: Kirim token saat koneksi WebSocket dibuat
      const token = localStorage.getItem('token');
      return {
        authorization: token ? `Bearer ${token}` : '',
      };
    },
  }));
}

// 4. "Split" Link: kirim operasi ke link yang tepat
const link =
  typeof window !== 'undefined' && wsLink != null
    ? split(
        ({ query }) => {
          const definition = getMainDefinition(query);
          return (
            definition.kind === 'OperationDefinition' &&
            definition.operation === 'subscription'
          );
        },
        wsLink, // Jika true (ini subscription)
        httpAuthLink // Jika false (ini query/mutation)
      )
    : httpAuthLink; // Jika di server-side, hanya gunakan HTTP

// 5. Buat Client
const client = new ApolloClient({
  link: link,
  cache: new InMemoryCache(),
});

export function ApolloWrapper({ children }: { children: React.ReactNode }) {
  return <ApolloProvider client={client}>{children}</ApolloProvider>;
}