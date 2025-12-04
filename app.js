const express = require('express')
const {open} = require('sqlite')
const path = require('path')
const sqlite3 = require('sqlite3')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')

let database
const app = express()
app.use(express.json())

const initializeDBandServer = async () => {
  try {
    database = await open({
      filename: path.join(__dirname, 'twitterClone.db'),
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server is running on http://localhost:3000/')
    })
  } catch (error) {
    console.log(`Database error is ${error.message}`)
    process.exit(1)
  }
}

initializeDBandServer()

// API 1 - Register
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  const checkUser = `select username from user where username='${username}';`
  const dbUser = await database.get(checkUser)

  if (dbUser !== undefined) {
    response.status(400)
    response.send('User already exists')
  } else {
    if (password.length < 6) {
      response.status(400)
      response.send('Password is too short')
    } else {
      const hashedPassword = await bcrypt.hash(password, 10)
      const requestQuery = `insert into user(name, username, password, gender) values(
          '${name}','${username}','${hashedPassword}','${gender}');`
      await database.run(requestQuery)
      response.status(200)
      response.send('User created successfully')
    }
  }
})

// API 2 - Login
app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const checkUser = `select * from user where username='${username}';`
  const dbUserExist = await database.get(checkUser)

  if (dbUserExist !== undefined) {
    const checkPassword = await bcrypt.compare(password, dbUserExist.password)
    if (checkPassword === true) {
      const payload = {username}
      const jwtToken = jwt.sign(payload, 'secret_key')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  } else {
    response.status(400)
    response.send('Invalid user')
  }
})

// Authentication Middleware
const authenticationToken = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  } else {
    response.status(401)
    response.send('Invalid JWT Token')
  }

  if (jwtToken !== undefined) {
    jwt.verify(jwtToken, 'secret_key', async (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

// API 3 - User tweets feed
app.get(
  '/user/tweets/feed/',
  authenticationToken,
  async (request, response) => {
    const {username} = request
    const getUserIdQuery = `select user_id from user where username='${username}';`
    const getUserId = await database.get(getUserIdQuery)

    const getFollowerIdsQuery = `select following_user_id from follower 
    where follower_user_id=${getUserId.user_id};`
    const getFollowerIds = await database.all(getFollowerIdsQuery)

    const followerIds = getFollowerIds.map(each => each.following_user_id)

    const getTweetQuery = `select user.username, tweet.tweet, tweet.date_time as dateTime 
      from user inner join tweet 
      on user.user_id= tweet.user_id 
      where user.user_id in (${followerIds})
      order by tweet.date_time desc limit 4;`
    const responseResult = await database.all(getTweetQuery)
    response.send(responseResult)
  },
)

// API 4 - Following list
app.get('/user/following/', authenticationToken, async (request, response) => {
  const {username} = request
  const user = await database.get(
    `select user_id from user where username='${username}';`,
  )

  const following = await database.all(
    `select name from user where user_id in (
      select following_user_id from follower where follower_user_id=${user.user_id}
    );`,
  )

  response.send(following)
})

// API 5 - Followers list
app.get('/user/followers/', authenticationToken, async (request, response) => {
  const {username} = request
  const user = await database.get(
    `select user_id from user where username='${username}';`,
  )

  const followers = await database.all(
    `select name from user where user_id in (
      select follower_user_id from follower where following_user_id=${user.user_id}
    );`,
  )

  response.send(followers)
})

// API 6 - Tweet details
const api6Output = (tweetData, likesCount, replyCount) => {
  return {
    tweet: tweetData.tweet,
    likes: likesCount.likes,
    replies: replyCount.replies,
    dateTime: tweetData.date_time,
  }
}

app.get('/tweets/:tweetId/', authenticationToken, async (request, response) => {
  const {tweetId} = request.params
  const {username} = request

  const user = await database.get(
    `select user_id from user where username='${username}';`,
  )

  const following = await database.all(
    `select following_user_id from follower where follower_user_id=${user.user_id};`,
  )
  const followingIds = following.map(each => each.following_user_id)

  const tweets = await database.all(
    `select tweet_id from tweet where user_id in (${followingIds});`,
  )
  const tweetIds = tweets.map(each => each.tweet_id)

  if (tweetIds.includes(parseInt(tweetId))) {
    const likes = await database.get(
      `select count(user_id) as likes from like where tweet_id=${tweetId};`,
    )
    const replies = await database.get(
      `select count(user_id) as replies from reply where tweet_id=${tweetId};`,
    )
    const tweetData = await database.get(
      `select tweet, date_time from tweet where tweet_id=${tweetId};`,
    )

    response.send(api6Output(tweetData, likes, replies))
  } else {
    response.status(401)
    response.send('Invalid Request')
  }
})

// API 7 - Tweet likes
const convertLikedUserNameDBObjectToResponseObject = dbObject => {
  return {likes: dbObject}
}

app.get(
  '/tweets/:tweetId/likes/',
  authenticationToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request

    const user = await database.get(
      `select user_id from user where username='${username}';`,
    )

    const following = await database.all(
      `select following_user_id from follower where follower_user_id=${user.user_id};`,
    )
    const followingIds = following.map(each => each.following_user_id)

    const tweets = await database.all(
      `select tweet_id from tweet where user_id in (${followingIds});`,
    )
    const tweetIds = tweets.map(each => each.tweet_id)

    if (tweetIds.includes(parseInt(tweetId))) {
      const users = await database.all(
        `select user.username as likes 
         from user inner join like
         on user.user_id=like.user_id 
         where like.tweet_id=${tweetId};`,
      )
      const names = users.map(each => each.likes)

      response.send(convertLikedUserNameDBObjectToResponseObject(names))
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  },
)

// API 8 - Tweet replies
const convertUserNameReplyedDBObjectToResponseObject = dbObject => {
  return {replies: dbObject}
}

app.get(
  '/tweets/:tweetId/replies/',
  authenticationToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request

    const user = await database.get(
      `select user_id from user where username='${username}';`,
    )

    const following = await database.all(
      `select following_user_id from follower where follower_user_id=${user.user_id};`,
    )
    const followingIds = following.map(each => each.following_user_id)

    const tweets = await database.all(
      `select tweet_id from tweet where user_id in (${followingIds});`,
    )
    const tweetIds = tweets.map(each => each.tweet_id)

    if (tweetIds.includes(parseInt(tweetId))) {
      const replies = await database.all(
        `select user.name, reply.reply 
         from user inner join reply 
         on user.user_id=reply.user_id 
         where reply.tweet_id=${tweetId};`,
      )

      response.send(
        convertUserNameReplyedDBObjectToResponseObject(replies),
      )
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  },
)

// ✅ FIXED API 9 - User tweets list
app.get('/user/tweets/', authenticationToken, async (request, response) => {
  const {username} = request

  const user = await database.get(
    `select user_id from user where username='${username}';`,
  )

  const tweetsQuery = `
    SELECT 
      tweet.tweet,
      tweet.date_time AS dateTime,
      (SELECT COUNT(*) FROM like WHERE like.tweet_id = tweet.tweet_id) AS likes,
      (SELECT COUNT(*) FROM reply WHERE reply.tweet_id = tweet.tweet_id) AS replies
    FROM tweet
    WHERE user_id = ${user.user_id};
  `

  const tweets = await database.all(tweetsQuery)
  response.send(tweets)
})

// API 10 - Create Tweet
app.post('/user/tweets/', authenticationToken, async (request, response) => {
  const {username} = request
  const user = await database.get(
    `select user_id from user where username='${username}';`,
  )

  const {tweet} = request.body
  const currentDate = new Date().toISOString().replace('T', ' ')

  const insertTweet = `insert into tweet (tweet, user_id, date_time) 
    values ("${tweet}", ${user.user_id}, '${currentDate}');`

  await database.run(insertTweet)
  response.send('Created a Tweet')
})

// API 11 - Delete Tweet
app.delete(
  '/tweets/:tweetId/',
  authenticationToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request

    const user = await database.get(
      `select user_id from user where username='${username}';`,
    )

    const tweets = await database.all(
      `select tweet_id from tweet where user_id=${user.user_id};`,
    )
    const tweetIds = tweets.map(each => each.tweet_id)

    if (tweetIds.includes(parseInt(tweetId))) {
      await database.run(`delete from tweet where tweet_id=${tweetId}`)
      response.send('Tweet Removed')
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  },
)

module.exports = app
