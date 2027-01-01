// What every screen needs: the shop's stock, who is logged in, and the things
// they can do.
import { createContext, useContext } from 'react'

export const Shop = createContext(null)
export const useShop = () => useContext(Shop)
