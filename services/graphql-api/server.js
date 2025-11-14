const express = require('express');
const { ApolloServer } = require('apollo-server-express');
const { PubSub } = require('graphql-subscriptions');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const http = require('http');
const { WebSocketServer } = require('ws');
const { useServer } = require('graphql-ws/lib/use/ws');
const { makeExecutableSchema } = require('@graphql-tools/schema');
const { ApolloServerPluginDrainHttpServer } = require('apollo-server-core');

// --- Import Baru untuk Auth ---
require('dotenv').config();
const fs = require('fs');
const jwt = require('jsonwebtoken');

// --- Baca Public Key ---
const PUBLIC_KEY_PATH = process.env.PUBLIC_KEY_PATH;
let JWT_PUBLIC_KEY;
try {
  JWT_PUBLIC_KEY = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');
  console.log('Successfully loaded JWT public key for WS verification.');
} catch (err) {
  console.error('CRITICAL: Failed to read JWT public key!', err);
  process.exit(1);
}
// -------------------------

const app = express();
const pubsub = new PubSub();
const TASK_ADDED = 'TASK_ADDED';
const TASK_UPDATED = 'TASK_UPDATED';
const TASK_DELETED = 'TASK_DELETED';

app.use(cors({
  origin: [
    'http://localhost:3000', // API Gateway
    'http://localhost:3002', // Frontend
    'http://api-gateway:3000', // Docker container name
    'http://frontend-app:3002' // Docker container name
  ],
  credentials: true
}));

// In-memory data store
let tasks = [
  {
    id: '1',
    title: 'Setup Project Structure',
    description: 'Create initial files and folders for microservices.',
    status: 'COMPLETED',
    authorEmail: 'admin@example.com',
    createdAt: new Date().toISOString(),
  },
  {
    id: '2',
    title: 'Implement JWT Authentication',
    description: 'Add login/register to User service and verification in Gateway.',
    status: 'IN_PROGRESS',
    authorEmail: 'dev@example.com',
    createdAt: new Date().toISOString(),
  }
];

// GraphQL type definitions (Schema)
const typeDefs = `
  enum TaskStatus {
    PENDING
    IN_PROGRESS
    COMPLETED
  }
  type Task {
    id: ID!
    title: String!
    description: String!
    status: TaskStatus!
    authorEmail: String!
    createdAt: String!
  }
  type Query {
    tasks: [Task!]!
    task(id: ID!): Task
  }
  type Mutation {
    createTask(title: String!, description: String!): Task!
    updateTaskStatus(id: ID!, status: TaskStatus!): Task
    deleteTask(id: ID!): Boolean!
  }
  type Subscription {
    taskAdded: Task!
    taskUpdated: Task!
    taskDeleted: ID!
  }
`;

// GraphQL resolvers
const resolvers = {
  Query: {
    tasks: () => tasks,
    task: (_, { id }) => tasks.find(task => task.id === id),
  },
  Mutation: {
    createTask: (_, { title, description }, context) => {
      // Perbaikan 'Guest': Cek context.userEmail
      if (!context.userEmail) {
        throw new Error('Not authenticated');
      }
      const newTask = {
        id: uuidv4(),
        title,
        description,
        status: 'PENDING',
        authorEmail: context.userEmail,
        createdAt: new Date().toISOString(),
      };
      tasks.push(newTask);
      pubsub.publish(TASK_ADDED, { taskAdded: newTask });
      return newTask;
    },
    updateTaskStatus: (_, { id, status }, context) => {
      if (!context.userEmail) {
        throw new Error('Not authenticated');
      }
      const taskIndex = tasks.findIndex(task => task.id === id);
      if (taskIndex === -1) {
        throw new Error('Task not found');
      }
      const updatedTask = {
        ...tasks[taskIndex],
        status,
      };
      tasks[taskIndex] = updatedTask;
      pubsub.publish(TASK_UPDATED, { taskUpdated: updatedTask });
      return updatedTask;
    },
    deleteTask: (_, { id }, context) => {
      if (!context.userEmail) {
        throw new Error('Not authenticated');
      }
      const taskIndex = tasks.findIndex(task => task.id === id);
      if (taskIndex === -1) {
        return false;
      }
      tasks.splice(taskIndex, 1);
      pubsub.publish(TASK_DELETED, { taskDeleted: id });
      return true;
    },
  },
  Subscription: {
    taskAdded: {
      subscribe: () => pubsub.asyncIterator([TASK_ADDED]),
    },
    taskUpdated: {
      subscribe: () => pubsub.asyncIterator([TASK_UPDATED]),
    },
    taskDeleted: {
      subscribe: () => pubsub.asyncIterator([TASK_DELETED]),
    },
  },
};


// --- FUNGSI BARU UNTUK VERIFIKASI TOKEN ---
const verifyJwt = (token) => {
  try {
    const decoded = jwt.verify(token, JWT_PUBLIC_KEY, { algorithms: ['RS256'] });
    return { userEmail: decoded.email, userId: decoded.id };
  } catch (err) {
    console.warn(`[GraphQL Auth] Invalid token: ${err.message}`);
    return { userEmail: null, userId: null };
  }
};

async function startServer() {
  
  // Buat schema
  const schema = makeExecutableSchema({ typeDefs, resolvers });
  
  // Buat HTTP server
  const httpServer = http.createServer(app);
  
  // Buat WebSocket server
  const wsServer = new WebSocketServer({
    server: httpServer,
    path: '/graphql',
  });

  // Siapkan server cleanup
  const serverCleanup = useServer({ 
    schema,
    context: (ctx, msg, args) => {
      // ctx.connectionParams adalah payload dari frontend (apollo-client)
      const connectionParams = ctx.connectionParams || {};
      const { authorization } = connectionParams;
      
      if (authorization) {
        const token = authorization.split(' ')[1];
        const userContext = verifyJwt(token);
        console.log(`[WS Context] User connected: ${userContext.userEmail || 'Guest'}`);
        return userContext;
      }
      
      console.log(`[WS Context] User connected: Guest`);
      return { userEmail: null, userId: null };
    },
  }, wsServer);

  // Apollo Server (untuk HTTP)
  const server = new ApolloServer({
    schema,
    context: ({ req }) => {
      // HTTP context (dari Gateway)
      const authHeader = req.headers['authorization'];
      if (authHeader) {
        const token = authHeader.split(' ')[1];
        const userContext = verifyJwt(token);
        console.log(`[HTTP Context] User request: ${userContext.userEmail || 'Guest'}`);
        return userContext;
      }
      
      console.log(`[HTTP Context] User request: Guest`);
      return { userEmail: null, userId: null };
    },
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      { async serverWillStart() { return { async drainServer() { await serverCleanup.dispose(); } }; } },
      {
        requestDidStart() {
          return {
            willSendResponse(requestContext) {
              console.log(`GraphQL ${requestContext.request.operationName || 'Anonymous'} operation by ${requestContext.context.userEmail || 'Guest'}`);
            },
          };
        },
      },
    ],
  });

  await server.start();
  server.applyMiddleware({ app, path: '/graphql' });
  const PORT = process.env.PORT || 4000;
  
  httpServer.listen(PORT, () => {
    console.log(`噫 GraphQL API Server (Tasks) running on port ${PORT}`);
    console.log(`迫 GraphQL endpoint: http://localhost:${PORT}${server.graphqlPath}`);
    console.log(`藤 Subscriptions ready at ws://localhost:${PORT}${server.graphqlPath}`);
  });
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy',
    service: 'graphql-api',
    timestamp: new Date().toISOString(),
    data: {
      tasks: tasks.length
    }
  });
});

startServer().catch(error => {
  console.error('Failed to start GraphQL server:', error);
  process.exit(1);
});