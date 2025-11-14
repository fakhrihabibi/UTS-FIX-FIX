const express = require('express');
const { ApolloServer } = require('apollo-server-express');
const { PubSub } = require('graphql-subscriptions');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');

// --- Import Baru untuk Subscriptions ---
const http = require('http'); // 1. Import http
const { WebSocketServer } = require('ws'); // 2. Import WebSocketServer
const { useServer } = require('graphql-ws/lib/use/ws'); // 3. Import useServer
const { makeExecutableSchema } = require('@graphql-tools/schema'); // 4. Untuk menggabungkan typeDefs dan resolvers
const { ApolloServerPluginDrainHttpServer } = require('apollo-server-core'); // 5. Untuk graceful shutdown

const app = express();
const pubsub = new PubSub();

// Event Topics untuk Subscriptions
const TASK_ADDED = 'TASK_ADDED';
const TASK_UPDATED = 'TASK_UPDATED';
const TASK_DELETED = 'TASK_DELETED';

// Enable CORS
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

// --- Fungsi startServer yang Diperbarui ---
async function startServer() {
  
  // Buat schema
  const schema = makeExecutableSchema({ typeDefs, resolvers });
  
  // Buat HTTP server
  const httpServer = http.createServer(app);
  
  // Buat WebSocket server
  const wsServer = new WebSocketServer({
    server: httpServer,
    path: '/graphql', // Sesuaikan dengan path endpoint GraphQL Anda
  });

  // Siapkan server cleanup
  const serverCleanup = useServer({ 
    schema,
    // INI ADALAH PERBAIKAN PENTING UNTUK MASALAH 'GUEST'
    context: (ctx, msg, args) => {
      const req = ctx.extra.request;
      const userEmail = req?.headers['x-user-email'] || '';
      const userId = req?.headers['x-user-id'] || '';
      console.log(`[WS Context] User connected: ${userEmail || 'Guest'}`);
      return { userEmail, userId };
    },
  }, wsServer);

  // Buat Apollo Server
  const server = new ApolloServer({
    schema,
    context: ({ req }) => {
      // Ini untuk HTTP (Query & Mutation)
      const userEmail = req.headers['x-user-email'] || '';
      const userId = req.headers['x-user-id'] || '';
      return { userEmail, userId };
    },
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      {
        async serverWillStart() {
          return {
            async drainServer() {
              await serverCleanup.dispose();
            },
          };
        },
      },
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